import { refusFonction } from "@/lib/acces/garde";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { nouvelleCle, stockage } from "@/lib/storage";
import { extractTakenAt } from "@/lib/exif";
import { classifyDocument } from "@/lib/doc-classify";

export const dynamic = "force-dynamic";

/**
 * Photos et plans du dossier d'une fiche, pour « Remplir à partir de photos » (rôles bureau).
 *   GET  → les photos et PDF déjà dans le dossier (lead de la fiche, sinon son client) ;
 *   POST → téléverse des fichiers comme Documents de ce lead (sinon du client) : ce sont des
 *          preuves de chantier qu'Jean reconsultera (décision de l'admin, 2026-10-09).
 * ⚠️ Dette connue : supprimer un Document ne supprime pas son fichier (fichiers orphelins).
 */
const ROLES_AUTORISES = ["SUPERADMIN", "ADMIN", "OFFICE"];
const MAX_OCTETS = 30 * 1024 * 1024;
const MAX_FICHIERS = 12;

async function contexte(id: string) {
  const session = await auth();
  if (!session?.user) return { refus: NextResponse.json({ error: "Non autorisé" }, { status: 401 }) };
  if (!ROLES_AUTORISES.includes(session.user.role)) return { refus: NextResponse.json({ error: "Accès refusé" }, { status: 403 }) };
  const fiche = await (await prismaOrg()).db.fichePiece.findUnique({ where: { id }, select: { id: true, leadId: true, clientId: true } });
  if (!fiche) return { refus: NextResponse.json({ error: "Fiche introuvable." }, { status: 404 }) };
  if (!fiche.leadId && !fiche.clientId) return { refus: NextResponse.json({ error: "Cette fiche n'est rattachée à aucun dossier." }, { status: 422 }) };
  return { session, fiche };
}

/** Type d'un fichier, y compris une photo HEIC envoyée sans type par le navigateur. */
function typeDe(f: File): string {
  if (f.type) return f.type;
  if (/\.(heic|heif)$/i.test(f.name)) return "image/heic";
  if (/\.pdf$/i.test(f.name)) return "application/pdf";
  return "";
}
const accepte = (type: string) => type.startsWith("image/") || type === "application/pdf";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!(await auth())?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("fiches", _request); // module 13 R6
  if (refusAcces) return refusAcces;
  const c = await contexte(params.id);
  if (c.refus) return c.refus;
  const { fiche } = c;
  const docs = await (await prismaOrg()).db.document.findMany({
    where: {
      OR: [fiche.leadId && { leadId: fiche.leadId }, fiche.clientId && { clientId: fiche.clientId }].filter(Boolean) as object[],
      AND: [{ OR: [{ type: { startsWith: "image/" } }, { type: "application/pdf" }] }],
    },
    orderBy: { createdAt: "desc" },
    take: 60,
    select: { id: true, nom: true, type: true, createdAt: true },
  });
  return NextResponse.json({ documents: docs }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!(await auth())?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("fiches", request); // module 13 R6
  if (refusAcces) return refusAcces;
  const c = await contexte(params.id);
  if (c.refus) return c.refus;
  const { session, fiche } = c;
  const fd = await request.formData().catch(() => null);
  const fichiers = (fd?.getAll("file") ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  if (!fichiers.length) return NextResponse.json({ error: "Aucun fichier." }, { status: 400 });
  if (fichiers.length > MAX_FICHIERS) return NextResponse.json({ error: `${MAX_FICHIERS} fichiers au maximum à la fois.` }, { status: 400 });
  for (const f of fichiers) {
    if (!accepte(typeDe(f))) return NextResponse.json({ error: `« ${f.name} » : seulement des photos ou des PDF.` }, { status: 415 });
    if (f.size > MAX_OCTETS) return NextResponse.json({ error: `« ${f.name} » dépasse 30 Mo.` }, { status: 413 });
  }

  const st = stockage();
  const crees = [];
  for (const f of fichiers) {
    const type = typeDe(f);
    const octets = Buffer.from(await f.arrayBuffer());
    const nomInterne = await nouvelleCle(`${randomUUID()}${path.extname(f.name).slice(0, 10)}`);
    await st.put(nomInterne, octets, type, { sansEcrasement: true });
    const prisLe = type.startsWith("image/") ? await extractTakenAt(octets).catch(() => null) : null;
    crees.push(await (await prismaOrg()).db.document.create({
      data: {
        organizationId: await getOrgId(),
        nom: f.name,
        cheminFichier: nomInterne,
        type,
        taille: octets.length,
        categorie: classifyDocument(f.name, type),
        prisLe,
        leadId: fiche.leadId ?? null,
        clientId: fiche.leadId ? null : fiche.clientId,
        uploadedById: session.user.id,
      },
      select: { id: true, nom: true, type: true, createdAt: true },
    }));
  }
  return NextResponse.json({ ok: true, documents: crees });
}
