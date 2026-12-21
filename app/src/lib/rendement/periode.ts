/**
 * L7-01 — Périodes de la page Rendement (code PUR). Jours de QUÉBEC (America/Toronto), début à 0 h, fin EXCLUE.
 *  - glissante : 7, 30, 90 jours ou 12 mois finissant aujourd'hui inclus ;
 *  - semaine : lundi 0 h → lundi suivant 0 h (par défaut la semaine précédente, complète) ;
 *  - comparaison : toujours la période précédente de même longueur.
 * Même début de période que le calcul unique du coût par lead (lib/marketing/cout-par-lead.ts, `debutPeriode`).
 */
import { aujourdhuiQuebec, debutJourQuebec, decalerJour, finJourQuebec, lundiDe } from "@/lib/fuseau-quebec";

/**
 * « 12 mois » = 365 jours, comme les choix 7 / 30 / 90 / 365 du coût par lead (lib/marketing/entonnoir.ts PERIODES) :
 * les deux pages donnent alors le même chiffre. Réglable ici.
 */
export const JOURS_DOUZE_MOIS = 365;
export const PERIODES_RENDEMENT = [7, 30, 90, JOURS_DOUZE_MOIS] as const;
export type CleePeriode = (typeof PERIODES_RENDEMENT)[number];
export const PERIODE_DEFAUT: CleePeriode = 30;

export interface PeriodeRendement {
  /** Premier jour (AAAA-MM-JJ, Québec) et dernier jour INCLUS. */
  jourDebut: string;
  jourFin: string;
  /** Instants : [debut, fin[ (fin = minuit de Québec du lendemain du dernier jour). */
  debut: Date;
  fin: Date;
  jours: number;
}

/** Choix de l'URL (`?p=30`, `?p=12m`) → nombre de jours ; inconnu → 30. */
export function lirePeriodeRendement(v: unknown): CleePeriode {
  const s = String(v ?? "").trim().toLowerCase();
  if (s === "12m" || s === "12") return JOURS_DOUZE_MOIS;
  return PERIODES_RENDEMENT.find((p) => String(p) === s) ?? PERIODE_DEFAUT;
}

/** Période de `jours` jours de Québec finissant le jour `jourFin` inclus. */
export function periodeDeJours(jourFin: string, jours: number): PeriodeRendement {
  const n = Math.max(1, Math.floor(jours));
  const jourDebut = decalerJour(jourFin, -(n - 1));
  return { jourDebut, jourFin, debut: debutJourQuebec(jourDebut), fin: finJourQuebec(jourFin), jours: n };
}

/** Les `jours` derniers jours de Québec, aujourd'hui inclus. */
export function periodeGlissante(jours: number, maintenant: Date = new Date()): PeriodeRendement {
  return periodeDeJours(aujourdhuiQuebec(maintenant), jours);
}

/**
 * Période qui garde des bornes déjà calculées [debut, fin[ (ex. `periodeQuebec` de lib/marketing/cout-par-lead.ts, fin =
 * maintenant), avec ses jours de Québec (premier et dernier jour INCLUS) : pour lire la cohorte de Rendement depuis
 * un appelant qui a ses propres bornes.
 */
export function periodeDesInstants(debut: Date, fin: Date): PeriodeRendement {
  const jourDebut = aujourdhuiQuebec(debut);
  const jourFin = aujourdhuiQuebec(new Date(Math.max(fin.getTime() - 1, debut.getTime())));
  const jours = Math.round((Date.parse(`${jourFin}T00:00:00Z`) - Date.parse(`${jourDebut}T00:00:00Z`)) / 86_400_000) + 1;
  return { jourDebut, jourFin, debut, fin, jours };
}

/** Période précédente de même longueur (comparaison). */
export function periodePrecedente(p: PeriodeRendement): PeriodeRendement {
  return periodeDeJours(decalerJour(p.jourDebut, -1), p.jours);
}

/**
 * Semaine lundi 0 h → lundi suivant 0 h. `decalage` : 0 = semaine en cours, -1 = semaine précédente complète (défaut).
 */
export function semaine(maintenant: Date = new Date(), decalage = -1): PeriodeRendement {
  const lundi = decalerJour(lundiDe(aujourdhuiQuebec(maintenant)), 7 * decalage);
  return periodeDeJours(decalerJour(lundi, 6), 7);
}

/** L'instant tombe-t-il dans la période ([debut, fin[) ? Null = non. */
export function dans(d: Date | null | undefined, p: Pick<PeriodeRendement, "debut" | "fin">): boolean {
  return !!d && d >= p.debut && d < p.fin;
}

/** Libellé court : « 9 déc. – 15 déc. 2026 ». */
export function libellePeriode(p: Pick<PeriodeRendement, "jourDebut" | "jourFin">): string {
  const f = (j: string, annee: boolean) =>
    new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "short", ...(annee ? { year: "numeric" as const } : {}) }).format(new Date(`${j}T12:00:00Z`));
  return `${f(p.jourDebut, p.jourDebut.slice(0, 4) !== p.jourFin.slice(0, 4))} – ${f(p.jourFin, true)}`;
}
