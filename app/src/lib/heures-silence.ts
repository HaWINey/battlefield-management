/**
 * Heures de silence des textos (QUIET_HOURS, ex. « 21-09 » = de 21 h à 9 h),
 * évaluées en HEURE DE QUÉBEC. Le conteneur tourne en UTC : getHours()/setHours()
 * décalaient la plage de 4-5 h (silence de 17 h à 5 h, heure de Québec).
 */

import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";

/** Heure (0-23) à Québec pour l'instant donné. */
export function heureQuebec(d: Date): number {
  return partiesQuebec(d).heure;
}

function lirePlage(spec: string | undefined): { debut: number; fin: number } | null {
  const m = (spec ?? "").match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  return { debut: Number(m[1]), fin: Number(m[2]) };
}

/** Vrai si l'instant tombe dans la plage de silence (heure de Québec). */
export function dansHeuresSilence(now: Date, spec: string | undefined): boolean {
  const plage = lirePlage(spec);
  if (!plage) return false;
  const h = heureQuebec(now);
  const { debut, fin } = plage;
  return debut > fin ? h >= debut || h < fin : h >= debut && h < fin;
}

/**
 * L2A-39 — « Rien après 20 h » : AUCUN texto automatique entre 20 h et 8 h (heure de Québec, été comme hiver), quel que
 * soit le réglage. QUIET_HOURS ne peut qu'élargir le silence (ex. « 21-09 » → silence de 20 h à 9 h) ; absent ou
 * invalide, le silence de 20 h à 8 h reste (avant : sans la variable, plus aucun silence).
 */
export const HEURE_DEBUT_TEXTOS = 8;
export const HEURE_FIN_TEXTOS = 20;

/** Un texto automatique peut-il partir maintenant ? Entre 8 h et 20 h (Québec) ET hors de la plage QUIET_HOURS. */
export function textoPermisMaintenant(now: Date = new Date(), spec: string | undefined = process.env.QUIET_HOURS): boolean {
  const h = heureQuebec(now);
  if (h >= HEURE_FIN_TEXTOS || h < HEURE_DEBUT_TEXTOS) return false;
  return !dansHeuresSilence(now, spec);
}

/** Premier moment permis pour un texto (maintenant s'il l'est) : par pas de 15 min, au plus 48 h plus tard. */
export function prochainEnvoiPermis(now: Date = new Date(), spec: string | undefined = process.env.QUIET_HOURS): Date {
  if (textoPermisMaintenant(now, spec)) return now;
  const pas = 15 * 60_000;
  let t = Math.ceil(now.getTime() / pas) * pas;
  for (let n = 0; n < 192 && !textoPermisMaintenant(new Date(t), spec); n++) t += pas;
  return new Date(t);
}

/**
 * Prochaine fin de la plage de silence (fin:00 heure de Québec) : aujourd'hui si
 * l'heure de fin n'est pas encore passée, sinon demain. Défaut « 21-09 ».
 */
export function finHeuresSilence(now: Date, spec: string | undefined): Date {
  const fin = lirePlage(spec ?? "21-09")?.fin ?? 9;
  const p = partiesQuebec(now);
  let cible = instantQuebec(p.annee, p.mois, p.jour, fin);
  if (cible.getTime() <= now.getTime()) {
    const demain = new Date(Date.UTC(p.annee, p.mois - 1, p.jour + 1, 12));
    cible = instantQuebec(demain.getUTCFullYear(), demain.getUTCMonth() + 1, demain.getUTCDate(), fin);
  }
  return cible;
}

/**
 * « Dans N jours à H h, heure de Québec » : prend la DATE de Québec de `base`,
 * ajoute `jours`, et renvoie l'instant à `heure`:00 heure de Québec.
 * (setHours(10) sur un conteneur en UTC donnait 6 h ou 5 h à Québec.)
 */
export function jourQuebecA(base: Date, jours: number, heure: number): Date {
  const p = partiesQuebec(base);
  const j = new Date(Date.UTC(p.annee, p.mois - 1, p.jour + jours, 12));
  return instantQuebec(j.getUTCFullYear(), j.getUTCMonth() + 1, j.getUTCDate(), heure);
}
