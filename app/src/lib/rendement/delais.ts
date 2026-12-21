/**
 * L4-09 / L7-01 — Délais (code PUR) : fin de la visite, visite → soumission envoyée, médianes.
 *
 * Question Q1 de l'admin NON TRANCHÉE : alerte « visite → soumission » à 72 h (proposition de la fiche, au lieu des 5 jours
 * actuels dans la colonne « Soumission à faire »), réglable ici. Rien n'est branché dans cette vague.
 */

/** Seuil d'alerte « visite → soumission envoyée », en heures. */
export const SEUIL_VISITE_SOUMISSION_H = 72;

const JOUR = 86_400_000;

export interface RdvPourVisite {
  dateHeure: Date;
  dureeMin: number | null;
  /** CONFIRME | ANNULE | COMPLETE | NO_SHOW */
  statut: string;
}

const STATUTS_EXCLUS = new Set(["ANNULE", "NO_SHOW"]);

/**
 * Fin de la visite d'un lead : fin (dateHeure + dureeMin) du DERNIER rendez-vous non annulé et non « client absent »
 * qui a commencé avant `avant` (ex. le premier envoi de la soumission ; défaut : maintenant) ; à défaut, `rdvAt` du lead
 * s'il est avant `avant` ; sinon null.
 */
export function finDeVisite(rdvs: RdvPourVisite[], rdvAt: Date | null, avant: Date = new Date()): Date | null {
  let fin: Date | null = null;
  for (const r of rdvs) {
    if (STATUTS_EXCLUS.has(r.statut) || r.dateHeure > avant) continue;
    const f = new Date(r.dateHeure.getTime() + (r.dureeMin ?? 0) * 60_000);
    if (!fin || f > fin) fin = f;
  }
  if (fin) return fin;
  return rdvAt && rdvAt <= avant ? rdvAt : null;
}

/** Jours (une décimale) de la fin de visite au premier envoi ; null s'il manque une date ou si l'envoi précède la visite. */
export function delaiVisiteSoumissionJours(finVisite: Date | null, premierEnvoiLe: Date | null): number | null {
  if (!finVisite || !premierEnvoiLe || premierEnvoiLe < finVisite) return null;
  return Math.round(((premierEnvoiLe.getTime() - finVisite.getTime()) / JOUR) * 10) / 10;
}

/** « Visite il y a N j » (jours entiers écoulés) ; null sans visite. */
export function joursDepuisVisite(finVisite: Date | null, maintenant: Date = new Date()): number | null {
  if (!finVisite || finVisite > maintenant) return null;
  return Math.floor((maintenant.getTime() - finVisite.getTime()) / JOUR);
}

/** La soumission tarde-t-elle (visite passée depuis plus que le seuil, pas encore envoyée) ? */
export function visiteEnRetard(finVisite: Date | null, premierEnvoiLe: Date | null, maintenant: Date = new Date(), seuilH = SEUIL_VISITE_SOUMISSION_H): boolean {
  return !!finVisite && !premierEnvoiLe && maintenant.getTime() - finVisite.getTime() >= seuilH * 3_600_000;
}

/** Médiane ; null si vide. */
export function mediane(valeurs: number[]): number | null {
  const v = valeurs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Moyenne ; null si vide. */
export function moyenne(valeurs: number[]): number | null {
  const v = valeurs.filter((x) => Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
