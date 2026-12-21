/**
 * Calendrier ouvrable du démarrage de projet (module 16) — code PUR, en JOURS « AAAA-MM-JJ » (aucun fuseau).
 * Jour ouvrable = lundi à vendredi, hors fériés du Québec (lib/planning.ts), hors vacances de la construction
 * (été : 2 semaines à partir de l'avant-dernier dimanche de juillet ; Fêtes : 2 semaines à partir du dimanche
 * du 25 décembre ou d'avant) et hors fermetures propres à l'entreprise (Réglages).
 */
import { quebecHolidays } from "@/lib/planning";

export type Jour = string; // AAAA-MM-JJ

export interface Fermeture { debut: Jour; fin: Jour; nom?: string }
export interface ParamCalendrier {
  /** Vacances de la construction (été + Fêtes) non travaillées. Défaut : oui. */
  vacancesConstruction?: boolean;
  fermetures?: Fermeture[];
}

const MS = 86_400_000;
export const versDate = (j: Jour): Date => new Date(`${j}T00:00:00.000Z`);
export const versJour = (d: Date): Jour => d.toISOString().slice(0, 10);
export const plusJours = (j: Jour, n: number): Jour => versJour(new Date(versDate(j).getTime() + n * MS));
const jourSemaine = (j: Jour): number => versDate(j).getUTCDay();

/** Jour (heure de Québec) d'un instant. */
export function jourQuebec(d: Date): Jour {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Vacances de la construction de l'année : été, et Fêtes qui COMMENCENT cette année-là. */
export function vacancesConstruction(annee: number): Fermeture[] {
  // Été : avant-dernier dimanche de juillet, 14 jours.
  const dimanches: Jour[] = [];
  for (let j = 1; j <= 31; j++) {
    const x = `${annee}-07-${String(j).padStart(2, "0")}`;
    if (jourSemaine(x) === 0) dimanches.push(x);
  }
  const ete = dimanches[dimanches.length - 2];
  // Fêtes : dimanche du 25 décembre ou le précédant, 14 jours.
  let fetes = `${annee}-12-25`;
  while (jourSemaine(fetes) !== 0) fetes = plusJours(fetes, -1);
  return [
    { debut: ete, fin: plusJours(ete, 13), nom: "Vacances de la construction (été)" },
    { debut: fetes, fin: plusJours(fetes, 13), nom: "Vacances de la construction (Fêtes)" },
  ];
}

export function lireFermetures(v: unknown): Fermeture[] {
  if (!Array.isArray(v)) return [];
  const ok = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  return v.flatMap((f) => (f && typeof f === "object" && ok((f as Fermeture).debut) && ok((f as Fermeture).fin) ? [{ debut: (f as Fermeture).debut, fin: (f as Fermeture).fin, nom: typeof (f as Fermeture).nom === "string" ? (f as Fermeture).nom : undefined }] : []));
}

export class Calendrier {
  private readonly vacances = new Map<number, Fermeture[]>();
  constructor(private readonly p: ParamCalendrier = {}) {}

  private ferme(j: Jour): boolean {
    if (this.p.fermetures?.some((f) => j >= f.debut && j <= f.fin)) return true;
    if (this.p.vacancesConstruction === false) return false;
    const a = Number(j.slice(0, 4));
    for (const an of [a - 1, a]) {
      let v = this.vacances.get(an);
      if (!v) this.vacances.set(an, (v = vacancesConstruction(an)));
      if (v.some((f) => j >= f.debut && j <= f.fin)) return true;
    }
    return false;
  }

  ouvrable(j: Jour): boolean {
    const js = jourSemaine(j);
    if (js === 0 || js === 6) return false;
    if (quebecHolidays(Number(j.slice(0, 4))).has(j)) return false;
    return !this.ferme(j);
  }

  /** Premier jour ouvrable ≥ j. */
  prochain(j: Jour): Jour {
    let x = j;
    while (!this.ouvrable(x)) x = plusJours(x, 1);
    return x;
  }

  /** Dernier jour ouvrable ≤ j. */
  precedent(j: Jour): Jour {
    let x = j;
    while (!this.ouvrable(x)) x = plusJours(x, -1);
    return x;
  }

  /** j décalé de n jours ouvrables (n < 0 : vers le passé ; 0 : j tel quel). */
  decaler(j: Jour, n: number): Jour {
    let x = j;
    const pas = n >= 0 ? 1 : -1;
    for (let r = Math.abs(Math.trunc(n)); r > 0; ) {
      x = plusJours(x, pas);
      if (this.ouvrable(x)) r--;
    }
    return x;
  }

  /** Jour ouvrable n° k (1 = le premier jour ouvrable ≥ debut). */
  jourN(debut: Jour, k: number): Jour {
    return this.decaler(this.prochain(debut), Math.max(1, Math.trunc(k)) - 1);
  }

  /** Nombre de jours ouvrables de a à b, bornes incluses (0 si b < a). */
  compter(a: Jour, b: Jour): number {
    let n = 0;
    for (let x = a; x <= b; x = plusJours(x, 1)) if (this.ouvrable(x)) n++;
    return n;
  }

  /** Écart signé en jours ouvrables de a vers b (b après a : positif). a et b ouvrables. */
  ecart(a: Jour, b: Jour): number {
    if (a === b) return 0;
    return b > a ? this.compter(a, b) - 1 : -(this.compter(b, a) - 1);
  }
}
