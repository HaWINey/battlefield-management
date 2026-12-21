/**
 * Scanner de factures — FILE des reçus (table RecuScan) : dépôt, lecture IA en arrière-plan (job SCAN_RECU), vue pour
 * les écrans et le connecteur, fin de parcours (enregistré / rejeté / à relire).
 *
 * Lecture : `lireRecuScan` prend un BAIL de 3 min (luLe posé pendant que le statut reste A_LIRE) pour qu'une lecture
 * immédiate (route avec ?attendre=1) et le job ne lisent jamais le même reçu en même temps. 3 essais : un échec avant le
 * 3e lève (le job réessaie plus tard), le 3e passe le reçu en ERREUR avec le vrai message.
 * Le quota d'appels IA (lib/ia-quota.ts) est compté à la LECTURE, au nom de la personne qui a déposé le reçu ; quota
 * atteint → ERREUR avec le message du quota (« Relire » plus tard).
 * Lots (jusqu'à 30 reçus d'un coup) : un passage du répartiteur traite jusqu'à 20 jobs à la suite ; pour ne pas bloquer
 * les autres jobs (rappels, textos) derrière 20 lectures d'IA, au plus LECTURES_PAR_MINUTE lectures démarrent par minute
 * dans ce processus, les suivantes sont reportées d'une minute.
 */
import type { Prisma, ScheduledJob } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ignorerErreur, journal } from "@/lib/journal";
import { stockage } from "@/lib/storage";
import { messageErreurIa } from "@/lib/llm";
import { reserverAppelIa } from "@/lib/ia-quota";
import { getClotureDate } from "@/lib/accounting/posting";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";
import { lireRecuImage, lireRecuPdf, lireRecuTexte } from "@/lib/receipt-ai";
import { controlerRecu } from "@/lib/scan/controles";
import { suggestionsPour } from "./suggestions";
import { aviserRecuLu } from "./avis";
import {
  CONFIANCE_SURE, type ControleRecu, type LectureRecu, type OrigineRecuScan, type RecuScanVue, type StatutRecuScan, type SuggestionsRecu,
} from "./types";

type Db = Prisma.TransactionClient;

export const TYPE_JOB_SCAN_RECU = "SCAN_RECU";
/** Nombre d'essais de lecture avant de passer le reçu en ERREUR. */
export const ESSAIS_MAX = 3;
/** Lectures en arrière-plan qui peuvent démarrer par minute (par processus). */
export const LECTURES_PAR_MINUTE = 6;
/** Durée du bail d'une lecture en cours (la route a 120 s au plus). */
const BAIL_MS = 3 * 60_000;
/** Largeur des images envoyées au modèle : assez pour les petits caractères d'un reçu de caisse. */
const LARGEUR_IMAGE = 2000;

const STATUTS_FILE: StatutRecuScan[] = ["A_LIRE", "LU", "ERREUR"];

export async function deposerRecu(
  db: Db,
  organizationId: string,
  o: {
    documentId: string | null;
    texte: string | null;
    nomFichier: string | null;
    typeFichier: string | null;
    origine: OrigineRecuScan;
    soumisParId: string | null;
    projetIndiqueId?: string | null;
    noteTerrain?: string | null;
  },
): Promise<{ id: string }> {
  const recu = await db.recuScan.create({
    data: {
      organizationId,
      statut: "A_LIRE",
      origine: o.origine,
      documentId: o.documentId,
      texte: o.texte,
      nomFichier: o.nomFichier?.slice(0, 250) ?? null,
      typeFichier: o.typeFichier,
      soumisParId: o.soumisParId,
      projetIndiqueId: o.projetIndiqueId ?? null,
      noteTerrain: o.noteTerrain?.slice(0, 2000) ?? null,
    },
    select: { id: true },
  });
  await planifierLecture(db, organizationId, recu.id);
  return recu;
}

async function planifierLecture(db: Db, organizationId: string, recuScanId: string): Promise<void> {
  await db.scheduledJob.create({
    data: { organizationId, type: TYPE_JOB_SCAN_RECU, runAt: new Date(), status: "PENDING", payload: { recuScanId } },
  });
}

/** Erreur définitive (rien à réessayer) : le reçu passe en ERREUR tout de suite. */
class ErreurLecture extends Error {}

/** Contenu prêt pour l'agent de lecture. */
async function lireContenu(recu: { organizationId: string; documentId: string | null; texte: string | null }, db: Db): Promise<LectureRecu> {
  if (!recu.documentId) {
    const texte = (recu.texte ?? "").trim();
    if (texte.length < 15) throw new ErreurLecture("Texte trop court pour être lu.");
    return lireRecuTexte(texte);
  }
  const doc = await db.document.findFirst({ where: { id: recu.documentId }, select: { cheminFichier: true, type: true } });
  if (!doc) throw new ErreurLecture("Le fichier archivé de ce reçu est introuvable.");
  const buffer = await stockage(recu.organizationId).get(doc.cheminFichier);
  const type = doc.type ?? "";
  if (type.startsWith("image/")) {
    // Mêmes réglages que l'ancienne route (rotation EXIF, JPEG), mais 2000 px pour mieux lire les petits caractères.
    const sharp = (await import("sharp")).default;
    const jpeg = await sharp(buffer).rotate().resize({ width: LARGEUR_IMAGE, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    return lireRecuImage([{ base64: jpeg.toString("base64"), mimeType: "image/jpeg" }]);
  }
  if (type === "application/pdf") {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse = require("pdf-parse/lib/pdf-parse.js");
    const parsed = await pdfParse(buffer).catch(() => null);
    const texte: string = parsed?.text?.trim() ?? "";
    // PDF numérisé (sans texte) : le modèle lit le PDF lui-même.
    return lireRecuPdf(buffer, texte.length >= 15 ? texte : null);
  }
  throw new ErreurLecture(`Type de fichier non lisible : ${type || "inconnu"} (photo ou PDF seulement).`);
}

type IssueLecture = "lu" | "erreur" | "occupe" | "rien";

async function lire(organizationId: string, recuScanId: string): Promise<IssueLecture> {
  const db = prismaPourOrg(prisma, organizationId);
  const maintenant = new Date();
  // Bail : seul celui qui le prend lit. Statut A_LIRE et pas de lecture en cours (ou bail expiré).
  const pris = await db.recuScan.updateMany({
    where: { id: recuScanId, statut: "A_LIRE", OR: [{ luLe: null }, { luLe: { lt: new Date(maintenant.getTime() - BAIL_MS) } }] },
    data: { luLe: maintenant, essais: { increment: 1 } },
  });
  if (pris.count === 0) {
    const r = await db.recuScan.findFirst({ where: { id: recuScanId }, select: { statut: true } });
    return r?.statut === "A_LIRE" ? "occupe" : "rien";
  }
  const recu = await db.recuScan.findFirstOrThrow({
    where: { id: recuScanId },
    select: { organizationId: true, documentId: true, texte: true, soumisParId: true, essais: true },
  });

  try {
    if (recu.soumisParId) {
      const u = await db.user.findFirst({ where: { id: recu.soumisParId }, select: { id: true, name: true, email: true } });
      if (u) {
        const q = await reserverAppelIa(u, "scan_depense");
        if (!q.ok) throw new ErreurLecture(q.message);
      }
    }
    const lecture = await lireContenu(recu, db);
    const cloture = await getClotureDate(db, organizationId);
    const controles = controlerRecu(lecture, { aujourdhui: aujourdhuiQuebec(), clotureLe: cloture ? cloture.toISOString().slice(0, 10) : null });
    await db.recuScan.update({
      where: { id: recuScanId },
      data: {
        statut: "LU",
        lecture: lecture as unknown as Prisma.InputJsonValue,
        controles: controles as unknown as Prisma.InputJsonValue,
        erreur: null,
        luLe: new Date(),
      },
    });
    await aviserRecuLu(organizationId, recuScanId).catch(ignorerErreur("scan-avis"));
    return "lu";
  } catch (e) {
    const definitif = e instanceof ErreurLecture || recu.essais >= ESSAIS_MAX;
    const message = e instanceof ErreurLecture ? e.message : messageErreurIa(e, "le scan de factures et reçus").slice(0, 500);
    await db.recuScan.update({
      where: { id: recuScanId },
      data: { statut: definitif ? "ERREUR" : "A_LIRE", erreur: message, luLe: null },
    });
    if (definitif) {
      if (!(e instanceof ErreurLecture)) journal.error(`[scan] lecture du reçu ${recuScanId} abandonnée après ${recu.essais} essais :`, e);
      return "erreur";
    }
    throw e;
  }
}

/** Lit un reçu de la file (job SCAN_RECU ou lecture immédiate de la route). Lève sur un échec qui mérite un autre essai. */
export async function lireRecuScan(organizationId: string, recuScanId: string): Promise<void> {
  await lire(organizationId, recuScanId);
}

/** Démarrages de lectures en arrière-plan de ce processus (fenêtre glissante d'une minute). */
const demarrages: number[] = [];

/** Vrai si une lecture peut démarrer maintenant (et la compte). PUR à part l'horloge passée en argument. */
export function placeDeLecture(maintenant: number, journalDemarrages: number[] = demarrages, max = LECTURES_PAR_MINUTE): boolean {
  while (journalDemarrages.length && journalDemarrages[0] <= maintenant - 60_000) journalDemarrages.shift();
  if (journalDemarrages.length >= max) return false;
  journalDemarrages.push(maintenant);
  return true;
}

async function replanifier(job: ScheduledJob, delaiMs: number): Promise<"reporte"> {
  await prismaPourOrg(prisma, job.organizationId).scheduledJob.update({
    where: { id: job.id },
    data: { status: "PENDING", runAt: new Date(Date.now() + delaiMs) },
  });
  return "reporte";
}

/** Handler du job SCAN_RECU (lib/jobs/executer.ts) : tourne dans l'organisation du job. */
export async function traiterJobScanRecu(job: ScheduledJob): Promise<string | void> {
  const recuScanId = (job.payload as { recuScanId?: unknown } | null)?.recuScanId;
  if (typeof recuScanId !== "string" || !recuScanId) return "saute";
  const etat = await prismaPourOrg(prisma, job.organizationId).recuScan.findFirst({ where: { id: recuScanId }, select: { statut: true } });
  if (etat?.statut !== "A_LIRE") return "saute"; // déjà lu (route), rejeté ou supprimé
  if (!placeDeLecture(Date.now())) return replanifier(job, 60_000);
  const issue = await lire(job.organizationId, recuScanId);
  // Lecture en cours ailleurs (route) : revenir après le bail ; si elle a échoué, ce job la reprend.
  if (issue === "occupe") return replanifier(job, BAIL_MS);
  return issue;
}

const SELECTION = {
  id: true, statut: true, origine: true, documentId: true, nomFichier: true, typeFichier: true, soumisParId: true, creeLe: true,
  projetIndiqueId: true, noteTerrain: true, lecture: true, controles: true, erreur: true, expenseId: true, billId: true, numeroCree: true,
} as const;
type RecuLu = Prisma.RecuScanGetPayload<{ select: typeof SELECTION }>;

/** Lecture « sûre » (PUR) : rien à vérifier, aucun doublon, fournisseur connu, confiance suffisante. */
export function estSur(statut: string, lecture: LectureRecu | null, controles: ControleRecu[], s: SuggestionsRecu | null): boolean {
  if (statut !== "LU" || !lecture || !s) return false;
  if (controles.length > 0 || s.doublons.length > 0 || !s.fournisseur) return false;
  return (lecture.confiance ?? 0) >= CONFIANCE_SURE;
}

async function versVues(db: Db, recus: RecuLu[], accesBanque: boolean): Promise<RecuScanVue[]> {
  const ids = [...new Set(recus.map((r) => r.soumisParId).filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const noms = new Map(users.map((u) => [u.id, u.name ?? u.email ?? null]));
  const out: RecuScanVue[] = [];
  for (const r of recus) {
    const lecture = (r.lecture as unknown as LectureRecu | null) ?? null;
    const controles = (r.controles as unknown as ControleRecu[] | null) ?? [];
    // Suggestions seulement pour un reçu lu qui attend sa validation (recalculées : relevé et droits du lecteur).
    const suggestions = lecture && r.statut === "LU"
      ? await suggestionsPour(db, lecture, { accesBanque, projetIndiqueId: r.projetIndiqueId, recuScanId: r.id })
      : null;
    out.push({
      id: r.id,
      statut: r.statut as StatutRecuScan,
      origine: r.origine as OrigineRecuScan,
      documentId: r.documentId,
      nomFichier: r.nomFichier,
      estImage: (r.typeFichier ?? "").startsWith("image/"),
      soumisParNom: r.soumisParId ? noms.get(r.soumisParId) ?? null : null,
      creeLe: r.creeLe.toISOString(),
      projetIndiqueId: r.projetIndiqueId,
      noteTerrain: r.noteTerrain,
      lecture,
      controles,
      suggestions,
      erreur: r.erreur,
      expenseId: r.expenseId,
      billId: r.billId,
      numeroCree: r.numeroCree,
      sur: estSur(r.statut, lecture, controles, suggestions),
    });
  }
  return out;
}

export async function listerFile(db: Db, o: { statuts?: StatutRecuScan[]; accesBanque: boolean; limite?: number }): Promise<RecuScanVue[]> {
  const recus = await db.recuScan.findMany({
    where: { statut: { in: o.statuts?.length ? o.statuts : STATUTS_FILE } },
    orderBy: { creeLe: "desc" },
    take: Math.min(Math.max(o.limite ?? 50, 1), 200),
    select: SELECTION,
  });
  return versVues(db, recus, o.accesBanque);
}

export async function vueRecuScan(db: Db, id: string, o: { accesBanque: boolean }): Promise<RecuScanVue | null> {
  const r = await db.recuScan.findFirst({ where: { id }, select: SELECTION });
  if (!r) return null;
  return (await versVues(db, [r], o.accesBanque))[0];
}

export async function marquerEnregistre(tx: Db, id: string, o: { expenseId?: string; billId?: string; numero: string; parId: string }): Promise<void> {
  await tx.recuScan.update({
    where: { id },
    data: {
      statut: "ENREGISTRE",
      expenseId: o.expenseId ?? null,
      billId: o.billId ?? null,
      numeroCree: o.numero,
      traiteLe: new Date(),
      traiteParId: o.parId,
    },
  });
}

export async function rejeterRecu(db: Db, id: string, parId: string): Promise<void> {
  const n = await db.recuScan.updateMany({
    where: { id, statut: { in: STATUTS_FILE } },
    data: { statut: "REJETE", traiteLe: new Date(), traiteParId: parId },
  });
  if (n.count === 0) throw new Error("Ce reçu est déjà enregistré ou rejeté.");
}

/** Remet un reçu lu (ou en erreur, ex. quota atteint) en lecture : nouvelle lecture IA par le job. */
export async function relireRecu(db: Db, id: string): Promise<void> {
  const r = await db.recuScan.findFirst({ where: { id }, select: { organizationId: true, statut: true } });
  if (!r) throw new Error("Reçu introuvable.");
  if (r.statut !== "LU" && r.statut !== "ERREUR") throw new Error("Seul un reçu lu ou en erreur peut être relu.");
  await db.recuScan.update({ where: { id }, data: { statut: "A_LIRE", essais: 0, erreur: null, luLe: null } });
  await planifierLecture(db, r.organizationId, id);
}
