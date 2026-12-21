import { NextResponse } from "next/server";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Role } from "@prisma/client";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { estEspacePlein } from "@/lib/acces/erreurs";
import { prismaOrg } from "@/lib/organisation/db";
import { nouvelleCle, stockage } from "@/lib/storage";
import { can, filtreProjetsVisibles } from "@/lib/securite/permissions";
import { aujourdhuiQuebec, debutJourQuebec } from "@/lib/fuseau-quebec";
import { MAX_UPLOAD_MB } from "@/lib/upload-client";
import { journal } from "@/lib/journal";
import { deposerRecu } from "@/lib/scan/file";
import { fichierRecuPermis, noteTerrainPropre, typeRecu, verifierLimiteJour } from "@/lib/scan/terrain";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Rôles qui déposent un reçu depuis le portail téléphone (la comptable et le vendeur porte-à-porte n'y ont pas accès). */
const ROLES_TERRAIN: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET", "FIELD"];

/**
 * Reçu du terrain (portail /m/recu) : une ou plusieurs photos (ou PDF) d'un reçu, le chantier et une note.
 * Chaque fichier est archivé comme Document (catégorie Factures, relié au chantier) puis déposé dans la file du
 * bureau (`deposerRecu`, origine TERRAIN) : la lecture IA se fait plus tard par le job, jamais ici. Aucun texto ni
 * courriel. La réponse ne contient aucun montant : l'employé voit seulement que son reçu est parti.
 * Limite : 20 dépôts par personne et par jour de Québec (compte en base).
 */
export async function POST(request: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user?.id) return NextResponse.json({ error: "Session expirée : reconnecte-toi." }, { status: 401 });
  const refusAcces = await refusFonction("ia_ocr_documents", request);
  if (refusAcces) return refusAcces;
  const role = user.role as Role;
  if (!ROLES_TERRAIN.includes(role) || !can({ role }, "lire", "projets")) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  const fd = await request.formData().catch(() => null);
  if (!fd) return NextResponse.json({ error: "Envoi illisible : réessaie." }, { status: 400 });
  const fichiers = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (!fichiers.length) return NextResponse.json({ error: "Aucune photo reçue." }, { status: 400 });
  const total = fichiers.reduce((s, f) => s + f.size, 0);
  if (total > MAX_UPLOAD_MB * 1024 * 1024) {
    return NextResponse.json({ error: `Photos trop lourdes (${MAX_UPLOAD_MB} Mo au plus par envoi). Envoie-les une à la fois.` }, { status: 413 });
  }
  const refuse = fichiers.find((f) => !fichierRecuPermis(f.type, f.name));
  if (refuse) return NextResponse.json({ error: `« ${refuse.name} » n'est ni une photo ni un PDF.` }, { status: 415 });

  const { db, orgId } = await prismaOrg();

  // Chantier : facultatif (essence, atelier…), mais s'il est donné, il doit être visible (même règle que les pages /m).
  const projetBrut = fd.get("projectId");
  const projectId = typeof projetBrut === "string" && projetBrut.trim() ? projetBrut.trim() : null;
  if (projectId) {
    const p = await db.project.findFirst({ where: { id: projectId, ...filtreProjetsVisibles({ id: user.id, role }) }, select: { id: true } });
    if (!p) return NextResponse.json({ error: "Ce chantier ne t'est pas accessible." }, { status: 403 });
  }
  const note = noteTerrainPropre(fd.get("note"));

  // 20 dépôts par jour de Québec et par personne.
  const deja = await db.recuScan.count({ where: { soumisParId: user.id, origine: "TERRAIN", creeLe: { gte: debutJourQuebec(aujourdhuiQuebec()) } } });
  const limite = verifierLimiteJour(deja, fichiers.length);
  if (!limite.ok) return NextResponse.json({ error: limite.message, restants: limite.restants }, { status: 429 });

  const ids: string[] = [];
  try {
    for (const f of fichiers) {
      const type = typeRecu(f.type, f.name);
      const buffer = Buffer.from(await f.arrayBuffer());
      const ext = path.extname(f.name) || (type === "application/pdf" ? ".pdf" : ".jpg");
      const storedName = await nouvelleCle(`${randomUUID()}${ext}`);
      await stockage().put(storedName, buffer, type);
      const doc = await db.document.create({
        data: {
          organizationId: orgId,
          nom: `Reçu terrain — ${f.name || "photo"}`.slice(0, 200),
          cheminFichier: storedName,
          type,
          taille: buffer.length,
          categorie: "FACTURE",
          projectId,
          note,
          uploadedById: user.id,
        },
        select: { id: true },
      });
      const r = await deposerRecu(db, orgId, {
        documentId: doc.id,
        texte: null,
        nomFichier: f.name || null,
        typeFichier: type,
        origine: "TERRAIN",
        soumisParId: user.id,
        projetIndiqueId: projectId,
        noteTerrain: note,
      });
      ids.push(r.id);
    }
  } catch (e) {
    if (estEspacePlein(e)) return NextResponse.json({ error: (e as Error).message, envoyes: ids.length }, { status: 413 });
    journal.error("[recu-terrain] dépôt impossible", e);
    return NextResponse.json({ error: "Le serveur n'a pas pu garder ton reçu. Réessaie dans un moment.", envoyes: ids.length }, { status: 500 });
  }
  return NextResponse.json({ ok: true, envoyes: ids.length, restants: limite.restants });
}
