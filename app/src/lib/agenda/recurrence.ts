/**
 * Plan 27 — occurrences d'un événement d'agenda sur une période (pur, testé). Tout en HEURE DE QUÉBEC :
 * une réunion « chaque lundi 8 h » reste à 8 h après le changement d'heure.
 */
import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";

export interface SerieAgenda {
  debut: Date;
  fin: Date;
  recFreq: string | null;
  recJours: number[];
  recFin: Date | null;
  exceptions: Date[];
  /** Journée entière : la fin de chaque occurrence se calcule en jours civils (jour du changement d'heure = 23 ou 25 h). */
  journeeEntiere?: boolean;
}

export interface Occurrence {
  debut: Date;
  fin: Date;
}

const JOUR = 86_400_000;
/** Garde-fou : jamais plus que ça d'occurrences pour une série (5 ans de jours ouvrables). */
const MAX = 2000;

function jourCivil(annee: number, mois: number, jour: number): { annee: number; mois: number; jour: number; dow: number } {
  const d = new Date(Date.UTC(annee, mois - 1, jour));
  return { annee: d.getUTCFullYear(), mois: d.getUTCMonth() + 1, jour: d.getUTCDate(), dow: d.getUTCDay() };
}

/** Occurrences qui chevauchent [debut, fin]. Une série sans recFreq = l'événement lui-même. */
export function occurrences(s: SerieAgenda, debut: Date, fin: Date): Occurrence[] {
  const duree = Math.max(0, s.fin.getTime() - s.debut.getTime());
  const chevauche = (o: Occurrence) => o.debut.getTime() < fin.getTime() && o.fin.getTime() > debut.getTime();
  if (!s.recFreq) {
    const o = { debut: s.debut, fin: s.fin };
    return chevauche(o) ? [o] : [];
  }
  const exceptions = new Set(s.exceptions.map((d) => d.getTime()));
  const base = partiesQuebec(s.debut);
  const base0 = jourCivil(base.annee, base.mois, base.jour);
  const jours = s.recFreq === "SEMAINE" ? (s.recJours.length ? s.recJours : [base0.dow]) : [];
  const finSerie = s.recFin ? s.recFin.getTime() : Infinity;
  // Journée entière : écart en jours civils entre le début et la fin, et heure de fin (Québec), au lieu d'une durée en ms.
  const pf = partiesQuebec(s.fin);
  const joursFin = Math.round((Date.UTC(pf.annee, pf.mois - 1, pf.jour) - Date.UTC(base0.annee, base0.mois - 1, base0.jour)) / JOUR);
  const res: Occurrence[] = [];
  // Premier jour à examiner : la veille de la période moins la durée (une occurrence commencée avant peut chevaucher).
  const depuis = Math.max(s.debut.getTime(), debut.getTime() - duree - JOUR);
  const p0 = partiesQuebec(new Date(depuis));
  let n = Math.max(0, Math.floor((Date.UTC(p0.annee, p0.mois - 1, p0.jour) - Date.UTC(base0.annee, base0.mois - 1, base0.jour)) / JOUR));
  for (let i = 0; i < 4000 && res.length < MAX; i++, n++) {
    const c = jourCivil(base0.annee, base0.mois, base0.jour + n);
    if (s.recFreq === "SEMAINE" && !jours.includes(c.dow)) continue;
    // Chaque mois le 31 (ou le 29, 30) : un mois plus court → son dernier jour.
    if (s.recFreq === "MOIS" && c.jour !== Math.min(base0.jour, new Date(Date.UTC(c.annee, c.mois, 0)).getUTCDate())) continue;
    const od = instantQuebec(c.annee, c.mois, c.jour, base.heure, base.minute);
    if (od.getTime() >= fin.getTime() || od.getTime() > finSerie) break;
    if (od.getTime() < s.debut.getTime() || exceptions.has(od.getTime())) continue;
    const o = {
      debut: od,
      fin: s.journeeEntiere ? instantQuebec(c.annee, c.mois, c.jour + joursFin, pf.heure, pf.minute) : new Date(od.getTime() + duree),
    };
    if (chevauche(o)) res.push(o);
  }
  return res;
}

/** Fin de série « AAAA-MM-JJ » (dernier jour inclus) → instant de la fin de ce jour à Québec. */
export function finDeSerie(cle: string | null | undefined): Date | null {
  if (!cle || !/^\d{4}-\d{2}-\d{2}$/.test(cle)) return null;
  const [a, m, j] = cle.split("-").map(Number);
  return instantQuebec(a, m, j, 23, 59);
}
