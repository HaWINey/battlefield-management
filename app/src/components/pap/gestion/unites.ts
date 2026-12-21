/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T5.1b, chantier F) — unités de la gestion du porte-à-porte. Module PUR.
 * Le rôle d'évaluation donne la superficie du terrain en m² ; au Québec, on parle de terrain en pieds carrés.
 */

/** 1 pi² = 0,09290304 m² (définition exacte : 1 pi = 0,3048 m). */
export const M2_PAR_PI2 = 0.09290304;

export const pi2VersM2 = (pi2: number): number => pi2 * M2_PAR_PI2;
export const m2VersPi2 = (m2: number): number => m2 / M2_PAR_PI2;

const nb = (n: number, max = 0) => new Intl.NumberFormat("fr-CA", { maximumFractionDigits: max }).format(n);

/** « 12 345 pi² » (arrondi à l'unité), ou « — ». */
export function formatPi2(m2: number | null | undefined): string {
  if (m2 == null || !Number.isFinite(m2)) return "—";
  return `${nb(Math.round(m2VersPi2(m2)))} pi²`;
}

/** « 450 k$ », « 1,25 M$ » (affichage compact des valeurs du rôle). */
export function formatValeurCourte(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 1_000_000) return `${nb(v / 1_000_000, 2)} M$`;
  if (Math.abs(v) >= 1_000) return `${nb(Math.round(v / 1_000))} k$`;
  return `${nb(Math.round(v))} $`;
}

/** Pourcentage « 42 % » d'une fraction (0,42), ou « — ». */
export function formatPourcent(f: number | null | undefined, decimales = 0): string {
  if (f == null || !Number.isFinite(f)) return "—";
  return `${nb(f * 100, decimales)} %`;
}

/** Couverture d'un territoire (portes déjà cognées / portes) bornée à [0, 1] ; null si aucune porte. */
export function couverture(cognees: number, total: number): number | null {
  if (!(total > 0)) return null;
  return Math.max(0, Math.min(1, cognees / total));
}
