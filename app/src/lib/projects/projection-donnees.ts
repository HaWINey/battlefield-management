/**
 * Lecture en base du COÛT PROJETÉ (lib/projects/projection.ts, pur) et réglage du seuil d'alerte d'écart de marge, par
 * organisation (lib/reglages.ts). La fiche du projet calcule la projection avec les lectures qu'elle a déjà (prévu vs
 * réel, revenu, état) ; cette lecture-ci sert au MCP (projets.projection). Aucun envoi : affichage seulement.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { CLES_MONTANT, prevuReelProjet, type CleMontant, type Comparaison } from "@/lib/prevu-reel";
import { revenuProjet } from "./revenu";
import { engageParPosteProjet } from "@/lib/achats/bons";
import { etatsProjets } from "./tableau";
import { calculerProjection, lireSeuil, prochaineEcheance, SEUIL_ECART_MAX, SEUIL_ECART_MIN, type FactureEcheance, type Projection } from "./projection";

/** Clé du réglage (par organisation ; « projets: » n'est pas une clé de plateforme). */
export const CLE_SEUIL_ECART = "projets:seuil-ecart-marge";

export async function lireSeuilEcart(): Promise<number> {
  return lireSeuil(await (await reglagesOrg()).lire(CLE_SEUIL_ECART));
}

export async function ecrireSeuilEcart(points: number): Promise<number> {
  if (!Number.isFinite(points) || points < SEUIL_ECART_MIN || points > SEUIL_ECART_MAX) throw new Error(`Seuil entre ${SEUIL_ECART_MIN} et ${SEUIL_ECART_MAX} points.`);
  await (await reglagesOrg()).ecrire(CLE_SEUIL_ECART, String(points));
  return lireSeuilEcart();
}

/** Prévu et réel par poste tirés de la comparaison prévu vs réel (null = aucun prévu). */
export function postesDeComparaison(c: Pick<Comparaison, "prevu" | "reel"> | null): { prevu: Partial<Record<CleMontant, number>> | null; reel: Partial<Record<CleMontant, number>> } {
  const reel: Partial<Record<CleMontant, number>> = {};
  const prevu: Partial<Record<CleMontant, number>> | null = c?.prevu ? {} : null;
  for (const k of CLES_MONTANT) {
    reel[k] = c?.reel[k] ?? 0;
    if (prevu && c?.prevu) prevu[k] = c.prevu[k];
  }
  return { prevu, reel };
}

/** Factures du projet → facturé encaissé (paiements reçus) et échéances. */
export function factureEncaisse(factures: (FactureEcheance & { statut: string })[]): number {
  return Math.round(factures.filter((f) => f.statut !== "ANNULEE").reduce((s, f) => s + f.paye, 0) * 100) / 100;
}

export interface ProjectionProjet extends Projection {
  projectId: string;
  avanceeSource: "taches" | "dates" | null;
  prochaineEcheance: { numero: string; reste: number; le: string } | null;
}

/** Projection complète d'un projet (MCP). Montants : rôles des finances seulement (contrôlé par l'appelant). */
export async function projectionProjet(projectId: string): Promise<ProjectionProjet | null> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { id: true, status: true } });
  if (!p) return null;
  const [comparaison, revenu, etats, factures, seuil, engage] = await Promise.all([
    prevuReelProjet(projectId).catch(() => null),
    revenuProjet(projectId),
    etatsProjets([projectId]).catch(() => null),
    db.invoice.findMany({ where: { projectId, statut: { not: "BROUILLON" } }, select: { numero: true, statut: true, total: true, dateEcheance: true, payments: { where: { sens: "RECU" }, select: { montant: true } } } }),
    lireSeuilEcart(),
    engageParPosteProjet(projectId),
  ]);
  const etat = etats?.get(projectId) ?? null;
  const fs = factures.map((f) => ({ numero: f.numero, statut: f.statut, total: Number(f.total), dateEcheance: f.dateEcheance, paye: f.payments.reduce((s, x) => s + Number(x.montant), 0) }));
  const { prevu, reel } = postesDeComparaison(comparaison);
  const projection = calculerProjection({
    vendu: revenu?.vendu ?? null, prevu, reel, engage,
    avancee: etat?.avanceeSource === "taches" ? etat.avancee : null,
    termine: p.status === "TERMINE",
    facture: revenu?.facture ?? 0, encaisse: factureEncaisse(fs), seuilEcartPoints: seuil,
  });
  return { ...projection, projectId, avanceeSource: etat?.avanceeSource ?? null, prochaineEcheance: prochaineEcheance(fs) };
}
