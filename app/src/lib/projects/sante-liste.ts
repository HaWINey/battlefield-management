/**
 * Santé des projets en LISTE (lot 6, suite de la passe 15) : le suivi du coût de tous les projets actifs en une lecture
 * GROUPÉE — une requête par table (pointages, dépenses, lignes de factures fournisseurs, prévu vs réel, état) au lieu
 * d'un `suiviCoutsProjet` par projet (60 au plus). L'assemblage est le même (`assemblerSuivi`, lib/projects/suivi-couts.ts) :
 * mêmes chiffres, comparés par sante-liste.test.ts.
 *
 * Aussi : la ligne « N projets en rouge » du bloc À faire du tableau de bord (rôles des finances, zéro = pas de ligne).
 * Aucun envoi : lecture seulement.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { prevuReelProjets } from "@/lib/prevu-reel";
import { assemblerSuivi, STATUTS_FACTURE_EXCLUS, type SuiviCouts } from "./suivi-couts";
import { etatsProjets, type LigneTableau } from "./tableau";

/** Ajoute `v` à la liste de `cle` dans `m`. */
function ranger<T>(m: Map<string, T[]>, cle: string | null | undefined, v: T) {
  if (!cle) return;
  const l = m.get(cle);
  if (l) l.push(v);
  else m.set(cle, [v]);
}

/**
 * Suivi du coût de plusieurs projets d'un coup. `etatsConnus` : états déjà lus par l'appelant (santesProjets), pour ne
 * pas relire le tableau. Absents de la carte = projets introuvables (comme `suiviCoutsProjet` → null).
 */
export async function suivisCoutsProjets(ids: string[], maintenant = new Date(), etatsConnus?: Map<string, LigneTableau> | null): Promise<Map<string, SuiviCouts>> {
  const out = new Map<string, SuiviCouts>();
  const uniques = [...new Set(ids)];
  if (!uniques.length) return out;
  const { db } = await prismaOrg();
  const dans = { projectId: { in: uniques } };
  const [projets, pointages, depenses, lignes, comparaisons, etats] = await Promise.all([
    db.project.findMany({ where: { id: { in: uniques } }, select: { id: true, dateDebut: true, dateFin: true, status: true } }),
    db.timeClockEntry.findMany({ where: { ...dans, heuresTravaillees: { not: null } }, select: { projectId: true, clockIn: true, heuresTravaillees: true } }),
    db.expense.findMany({ where: dans, select: { projectId: true, date: true, montant: true } }),
    // Ligne imputée à un projet de la liste, ou ligne sans projet sur une facture d'un projet de la liste (même règle).
    db.billLine.findMany({
      where: { bill: { statut: { notIn: [...STATUTS_FACTURE_EXCLUS] } }, OR: [{ projectId: { in: uniques } }, { projectId: null, bill: { projectId: { in: uniques } } }] },
      select: { projectId: true, montant: true, bill: { select: { date: true, projectId: true } } },
    }),
    prevuReelProjets(uniques).catch(() => null),
    etatsConnus ? Promise.resolve(etatsConnus) : etatsProjets(uniques, maintenant).catch(() => null),
  ]);
  const parPointage = new Map<string, { clockIn: Date; heuresTravaillees: unknown }[]>();
  for (const e of pointages) ranger(parPointage, e.projectId, e);
  const parDepense = new Map<string, { date: Date; montant: unknown }[]>();
  for (const e of depenses) ranger(parDepense, e.projectId, e);
  const parLigne = new Map<string, { montant: unknown; bill: { date: Date } }[]>();
  for (const l of lignes) ranger(parLigne, l.projectId ?? l.bill.projectId, l);
  for (const p of projets) {
    out.set(p.id, assemblerSuivi(
      p,
      { pointages: parPointage.get(p.id) ?? [], depenses: parDepense.get(p.id) ?? [], lignes: parLigne.get(p.id) ?? [] },
      comparaisons?.get(p.id) ?? null,
      etats?.get(p.id) ?? null,
      maintenant,
    ));
  }
  return out;
}

// ── Tableau de bord : « N projets en rouge » ─────────────────────────────────────────────────────────────────

/** Lien de la ligne : liste filtrée « en rouge », les plus malades d'abord. */
export const LIEN_PROJETS_ROUGES = "/projets?filtre=rouge&tri=sante";

/** Ligne du bloc À faire, PURE. `voit` = rôle des finances. Zéro ou rôle sans accès : null (pas de ligne). Jamais de montant. */
export function ligneProjetsRouges(nombre: number, voit: boolean): { texte: string; href: string } | null {
  if (!voit || !(nombre > 0)) return null;
  return { texte: `${nombre} projet${nombre > 1 ? "s" : ""} en rouge`, href: LIEN_PROJETS_ROUGES };
}

/** Nombre de projets actifs au rouge (même santé que la liste, lecture groupée). */
export async function compterProjetsRouges(maintenant = new Date()): Promise<number> {
  const { santesProjets } = await import("./sante");
  const m = await santesProjets(undefined, maintenant);
  return [...m.values()].filter((s) => s.niveau === "rouge").length;
}
