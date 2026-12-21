import { journal } from "@/lib/journal";
import path from "node:path";
import { prismaOrg } from "@/lib/organisation/db";
import { cleTeleversement, prefixeOrganisation, stockage } from "@/lib/storage";
import { getOrgId } from "@/lib/organisation/contexte";
import { cleAffichage } from "@/lib/images/heic";

/**
 * Effacement des fichiers du disque APRÈS une suppression en base (Loi 25 : un client, un projet
 * ou un devis supprimé ne laisse plus ses photos, PDF ou signatures sur le disque).
 *
 * À appeler une fois la suppression en base FAITE (jamais avant : si elle échoue, rien n'est perdu).
 * Les candidats sont relevés par l'appelant AVANT la suppression (ce que la cascade va emporter).
 *
 * Un même fichier peut servir à plusieurs lignes (le PDF d'une Soumission IA est à la fois un
 * Document et Quote.pdfCustomPath) : un fichier encore référencé quelque part n'est JAMAIS effacé.
 * Les miniatures (.thumbs/<id document>-w….webp) ne sont effacées que si le Document n'existe plus ;
 * la version affichable d'un HEIC (.affichage/<nom>.jpg) suit le fichier d'origine.
 * Un fichier déjà absent est ignoré ; toute autre erreur est journalisée sans faire échouer l'action.
 */
export interface CandidatEffacement {
  docId?: string | null;
  nomInterne?: string | null;
}

export interface PlanEffacement {
  fichiers: string[];
  miniaturesDe: string[];
}

/**
 * Clé d'un nom enregistré en base, ou "" si on ne doit jamais l'effacer (vide, traversée vers un
 * dossier caché, nom invalide). Exemple : le dernier segment, comme avant ; autre organisation (R7) :
 * « <id>/<dernier segment> » (cleTeleversement).
 */
function cleCandidate(nomInterne: string | null | undefined): string {
  if (!nomInterne) return "";
  let cle: string;
  try {
    cle = cleTeleversement(nomInterne);
  } catch {
    return "";
  }
  return path.basename(cle).startsWith(".") ? "" : cle;
}

/** Décision pure : quels fichiers et quelles miniatures effacer. */
export function planEffacement(
  candidats: CandidatEffacement[],
  nomsEncoreUtilises: Set<string>,
  docsEncoreExistants: Set<string>,
): PlanEffacement {
  const fichiers = new Set<string>();
  const miniaturesDe = new Set<string>();
  for (const c of candidats) {
    const nom = cleCandidate(c.nomInterne);
    if (nom && !nomsEncoreUtilises.has(nom)) fichiers.add(nom);
    if (c.docId && !docsEncoreExistants.has(c.docId)) miniaturesDe.add(c.docId);
  }
  return { fichiers: [...fichiers], miniaturesDe: [...miniaturesDe] };
}

async function nomsEncoreUtilises(noms: string[]): Promise<Set<string>> {
  if (noms.length === 0) return new Set();
  const { db } = await prismaOrg();
  const [docs, devis, pointages] = await Promise.all([
    db.document.findMany({ where: { cheminFichier: { in: noms } }, select: { cheminFichier: true } }),
    (await prismaOrg()).db.quote.findMany({
      where: { OR: [{ pdfCustomPath: { in: noms } }, { signaturePath: { in: noms } }] },
      select: { pdfCustomPath: true, signaturePath: true },
    }),
    db.timeClockEntry.findMany({
      where: { OR: [{ clockInPhoto: { in: noms } }, { clockOutPhoto: { in: noms } }] },
      select: { clockInPhoto: true, clockOutPhoto: true },
    }),
  ]);
  const utilises = new Set<string>();
  for (const d of docs) utilises.add(cleCandidate(d.cheminFichier));
  for (const q of devis) for (const n of [q.pdfCustomPath, q.signaturePath]) if (n) utilises.add(cleCandidate(n));
  for (const p of pointages) for (const n of [p.clockInPhoto, p.clockOutPhoto]) if (n) utilises.add(cleCandidate(n));
  return utilises;
}

async function effacer(cle: string): Promise<boolean> {
  try {
    return await stockage().delete(cle);
  } catch (e) {
    journal.error("[effacement] ", cle, (e as Error).message);
    return false;
  }
}

/** Efface du disque ce que plus rien n'utilise. Retourne le nombre de fichiers d'origine effacés. */
export async function effacerFichiersOrphelins(candidats: CandidatEffacement[]): Promise<number> {
  try {
    const noms = [...new Set(candidats.map((c) => cleCandidate(c.nomInterne)).filter(Boolean))];
    const ids = [...new Set(candidats.map((c) => c.docId).filter((x): x is string => Boolean(x)))];
    const [utilises, existants] = await Promise.all([
      nomsEncoreUtilises(noms),
      ids.length ? (await prismaOrg()).db.document.findMany({ where: { id: { in: ids } }, select: { id: true } }) : Promise.resolve([]),
    ]);
    const plan = planEffacement(candidats, utilises, new Set(existants.map((d) => d.id)));

    let n = 0;
    for (const nom of plan.fichiers) {
      if (await effacer(cleTeleversement(nom))) n++;
      await effacer(cleAffichage(nom));
    }
    if (plan.miniaturesDe.length) {
      const thumbs = `${prefixeOrganisation(await getOrgId())}.thumbs/`; // miniatures de l'organisation active (R7)
      const presentes = await stockage().list(thumbs).catch(() => []);
      const prefixes = plan.miniaturesDe.map((id) => `${thumbs}${id}-w`);
      for (const f of presentes) if (prefixes.some((p) => f.cle.startsWith(p))) await effacer(f.cle);
    }
    return n;
  } catch (e) {
    journal.error("[effacement] échec :", (e as Error).message);
    return 0;
  }
}
