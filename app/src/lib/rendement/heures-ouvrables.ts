/**
 * L4-08 / L7-01 — Minutes OUVRABLES entre deux instants (code PUR), en heure de Québec (changements d'heure compris).
 * Sert au délai du premier appel (« appelé en 4 min », % appelés en 5 min) et du premier contact.
 *
 * Question Q1 de l'admin NON TRANCHÉE : choix de la fiche par défaut (plage 8 h – 20 h, 7 jours sur 7, cible 5 minutes),
 * réglable par les constantes ci-dessous.
 */
import { aujourdhuiQuebec, decalerJour, instantQuebec } from "@/lib/fuseau-quebec";

/** Heure d'ouverture (incluse) et de fermeture (exclue), heure de Québec. */
export const HEURE_OUVERTURE = 8;
export const HEURE_FERMETURE = 20;
/** Jours ouvrables (0 = dimanche … 6 = samedi) : tous les jours. */
export const JOURS_OUVRABLES: readonly number[] = [0, 1, 2, 3, 4, 5, 6];
/** Cible du premier appel, en minutes ouvrables. */
export const SEUIL_PREMIER_APPEL_MIN = 5;

export interface PlageOuvrable {
  ouverture: number;
  fermeture: number;
  jours: readonly number[];
}
export const PLAGE_DEFAUT: PlageOuvrable = { ouverture: HEURE_OUVERTURE, fermeture: HEURE_FERMETURE, jours: JOURS_OUVRABLES };

/** Garde-fou : au-delà, le délai n'a plus de sens pour un premier appel (évite une boucle de plusieurs années). */
const JOURS_MAX = 800;

const jourSemaine = (jour: string) => new Date(`${jour}T12:00:00Z`).getUTCDay();
const parties = (jour: string) => jour.split("-").map(Number) as [number, number, number];

/** Minutes ouvrables (avec décimales) écoulées de `debut` à `fin` ; 0 si fin ≤ début. */
export function minutesOuvrables(debut: Date, fin: Date, plage: PlageOuvrable = PLAGE_DEFAUT): number {
  if (!(fin > debut)) return 0;
  const dernier = aujourdhuiQuebec(fin);
  let jour = aujourdhuiQuebec(debut);
  let ms = 0;
  for (let i = 0; i <= JOURS_MAX && jour <= dernier; i++, jour = decalerJour(jour, 1)) {
    if (!plage.jours.includes(jourSemaine(jour))) continue;
    const [a, m, j] = parties(jour);
    const o = instantQuebec(a, m, j, plage.ouverture).getTime();
    const f = instantQuebec(a, m, j, plage.fermeture).getTime();
    const de = Math.max(o, debut.getTime());
    const a2 = Math.min(f, fin.getTime());
    if (a2 > de) ms += a2 - de;
  }
  return ms / 60_000;
}

/** Instant où `minutes` minutes ouvrables se seront écoulées depuis `debut` (alerte « 5 min sans appel »). */
export function apresMinutesOuvrables(debut: Date, minutes: number, plage: PlageOuvrable = PLAGE_DEFAUT): Date {
  let reste = Math.max(0, minutes) * 60_000;
  let jour = aujourdhuiQuebec(debut);
  for (let i = 0; i <= JOURS_MAX; i++, jour = decalerJour(jour, 1)) {
    if (!plage.jours.includes(jourSemaine(jour))) continue;
    const [a, m, j] = parties(jour);
    const o = instantQuebec(a, m, j, plage.ouverture).getTime();
    const f = instantQuebec(a, m, j, plage.fermeture).getTime();
    const de = Math.max(o, debut.getTime());
    if (f <= de) continue;
    if (de + reste <= f) return new Date(de + reste);
    reste -= f - de;
  }
  return new Date(debut.getTime() + Math.max(0, minutes) * 60_000);
}
