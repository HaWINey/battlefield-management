import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import { nouvelleCle, stockage } from "@/lib/storage";
import { journal } from "@/lib/journal";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { deposerRecu, lireRecuScan, vueRecuScan } from "@/lib/scan/file";
import type { RecuScanVue } from "@/lib/scan/types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const ROLES = ["SUPERADMIN", "ADMIN", "OFFICE", "COMPTABLE"];
/** Fichiers par requête (l'écran envoie des paquets de 3, jusqu'à 30 par lot). */
const MAX_FICHIERS = 30;
/** Taille max d'un reçu (photo ou PDF). La requête entière reste sous la limite de Cloudflare (~100 Mo). */
const MAX_OCTETS = 25 * 1024 * 1024;

async function session(request: Request) {
  const s = await auth();
  if (!s?.user) return { refus: NextResponse.json({ error: "Non autorisé" }, { status: 401 }) } as const;
  const refusAcces = await refusFonction("ia_ocr_documents", request); // module 13 R6
  if (refusAcces) return { refus: refusAcces } as const;
  const role = s?.user?.role;
  if (!s?.user || !role || !ROLES.includes(role)) return { refus: NextResponse.json({ error: "Non autorisé" }, { status: 401 }) } as const;
  return { user: s.user } as const;
}

function raisonRefus(f: File): string | null {
  if (f.size === 0) return "fichier vide";
  if (f.size > MAX_OCTETS) return `fichier trop lourd (${Math.round(f.size / 1024 / 1024)} Mo, maximum ${MAX_OCTETS / 1024 / 1024} Mo)`;
  const type = f.type || "";
  if (!type.startsWith("image/") && type !== "application/pdf") return `type non supporté : ${type || "inconnu"} (photo ou PDF seulement)`;
  return null;
}

/**
 * Scan IA de factures / reçus de dépense — dépôt dans la file (lib/scan/file.ts) :
 *  - multipart : un ou PLUSIEURS fichiers (`file` répété ; photo ou PDF), chacun archivé comme Document puis déposé ;
 *    un fichier refusé (vide, trop lourd, mauvais type) n'empêche pas les autres ;
 *  - JSON { text } : texte collé (courriel de facture, etc.).
 * Réponse immédiate `{ ok, recus: [{ id, documentId, nom }], refuses: [{ nom, raison }] }` ; la lecture IA se fait par le
 * job SCAN_RECU. Un seul reçu, ou `?attendre=1` : lu tout de suite dans la requête, et `vue` (+ `vues`) en plus.
 * Le quota d'appels IA est compté à la lecture.
 */
export async function POST(request: Request) {
  const s = await session(request);
  if ("refus" in s) return s.refus;
  if (!process.env.OPENROUTER_API_KEY) {
    return NextResponse.json({ error: "OPENROUTER_API_KEY non configurée." }, { status: 503 });
  }
  const user = s.user;
  const { db, orgId } = await prismaOrg();
  const attendreDemande = new URL(request.url).searchParams.get("attendre") === "1";
  const contentType = request.headers.get("content-type") ?? "";
  const recus: { id: string; documentId: string | null; nom: string | null }[] = [];
  const refuses: { nom: string; raison: string }[] = [];

  try {
    if (contentType.includes("application/json")) {
      // ── Texte collé ──────────────────────────────────────────────────────
      const body = await request.json().catch(() => ({}));
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (text.length < 15) return NextResponse.json({ error: "Texte trop court." }, { status: 400 });
      const r = await deposerRecu(db, orgId, {
        documentId: null, texte: text.slice(0, 50_000), nomFichier: null, typeFichier: "text/plain", origine: "BUREAU", soumisParId: user.id,
      });
      recus.push({ id: r.id, documentId: null, nom: null });
    } else {
      // ── Fichiers (photos ou PDF) ─────────────────────────────────────────
      const fd = await request.formData();
      const fichiers = fd.getAll("file").filter((f): f is File => f instanceof File);
      if (fichiers.length === 0) return NextResponse.json({ error: "Aucun fichier" }, { status: 400 });
      for (const [i, file] of fichiers.entries()) {
        const nom = file.name || `reçu ${i + 1}`;
        if (i >= MAX_FICHIERS) {
          refuses.push({ nom, raison: `plus de ${MAX_FICHIERS} fichiers dans un envoi` });
          continue;
        }
        const raison = raisonRefus(file);
        if (raison) {
          refuses.push({ nom, raison });
          continue;
        }
        try {
          const buffer = Buffer.from(await file.arrayBuffer());
          const type = file.type;
          // Archiver le reçu (justificatif rattachable à la dépense)
          const ext = path.extname(file.name) || (type.startsWith("image/") ? ".jpg" : ".pdf");
          const storedName = await nouvelleCle(`${randomUUID()}${ext}`);
          await stockage().put(storedName, buffer, type);
          const doc = await db.document.create({
            data: { organizationId: orgId, nom: `Reçu — ${nom}`, cheminFichier: storedName, type, taille: buffer.length, uploadedById: user.id },
          });
          const r = await deposerRecu(db, orgId, {
            documentId: doc.id, texte: null, nomFichier: nom, typeFichier: type, origine: "BUREAU", soumisParId: user.id,
          });
          recus.push({ id: r.id, documentId: doc.id, nom });
        } catch (e) {
          journal.error(`[scan] dépôt de « ${nom} » :`, e);
          refuses.push({ nom, raison: `archivage impossible : ${(e as Error).message}`.slice(0, 200) });
        }
      }
      if (recus.length === 0) return NextResponse.json({ ok: false, error: "Aucun fichier accepté.", recus, refuses }, { status: 415 });
    }

    if (!(attendreDemande || recus.length === 1)) return NextResponse.json({ ok: true, recus, refuses });

    // Lecture immédiate (un seul reçu, ou ?attendre=1). Un échec reste dans la file : le job SCAN_RECU réessaie.
    const accesBanque = await accesBanqueCourant();
    const vues: RecuScanVue[] = [];
    for (const r of recus) {
      await lireRecuScan(orgId, r.id).catch((e) => journal.warn(`[scan] lecture immédiate de ${r.id} : ${(e as Error).message}`));
      const v = await vueRecuScan(db, r.id, { accesBanque });
      if (v) vues.push(v);
    }
    return NextResponse.json({ ok: true, recus, refuses, vue: vues[0] ?? null, vues });
  } catch (e) {
    journal.error("[scan] dépôt de reçus :", e);
    return NextResponse.json({ error: `Dépôt impossible : ${(e as Error).message}`.slice(0, 300), recus, refuses }, { status: 500 });
  }
}

/** Sondage de l'écran : `GET /api/ai/depense-scan?ids=a,b` → RecuScanVue[] (inconnus omis). */
export async function GET(request: Request) {
  const s = await session(request);
  if ("refus" in s) return s.refus;
  const ids = (new URL(request.url).searchParams.get("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 60);
  if (ids.length === 0) return NextResponse.json([]);
  const { db } = await prismaOrg();
  const accesBanque = await accesBanqueCourant();
  const vues: RecuScanVue[] = [];
  for (const id of ids) {
    const v = await vueRecuScan(db, id, { accesBanque });
    if (v) vues.push(v);
  }
  return NextResponse.json(vues);
}
