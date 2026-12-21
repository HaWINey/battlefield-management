/**
 * Plan de maison (plan mesures-reekon, § 8) — outils communs, PURS (ni React ni Prisma).
 *
 * Repère du plan d'étage : millimètres, x vers l'est, y vers le SUD (comme l'écran et comme
 * lib/fiches/geometrie.ts). Une rotation positive tourne dans le sens horaire à l'écran, comme le cap
 * d'un mur (0 = est, 90 = sud).
 */

import type { CoinMur, ElementSaisie, StatutMur } from "../types";

export type Point = [number, number];

/** 1 pied = 304,8 mm (pieds linéaires du bilan). */
export const MM_PAR_PI = 304.8;
/** 1 pi² = 92 903,04 mm². */
export const MM2_PAR_PI2 = MM_PAR_PI * MM_PAR_PI;

/**
 * Champs d'un élément que la saisie ne porte pas encore (ElementSaisie, lib/fiches/types.ts) mais que le
 * plan de maison sait lire s'ils arrivent (proposés dans integration/G.md) :
 *  - `statut` : ouverture existante, à BOUCHER (A_DEMOLIR) ou à PERCER (A_CONSTRUIRE) ;
 *  - `charniere` : côté des pentures d'une porte, vu de l'intérieur de la pièce (DEBUT = gauche) ;
 *  - `ouvreVers` : la porte ouvre vers l'intérieur de la pièce ou vers l'extérieur.
 * Absents = inconnus : rien n'est inventé (pas d'arc de porte dessiné, statut déduit du mur).
 */
export type ElementEtendu = ElementSaisie & {
  statut?: StatutMur | null;
  charniere?: CoinMur | null;
  ouvreVers?: "INTERIEUR" | "EXTERIEUR" | null;
};

const STATUTS: ReadonlySet<string> = new Set(["EXISTANT", "A_DEMOLIR", "A_CONSTRUIRE"]);

/** Statut propre d'un élément s'il en a un (champ facultatif, voir ElementEtendu). */
export function statutPropre(e: ElementSaisie): StatutMur | null {
  const s = (e as ElementEtendu).statut;
  return typeof s === "string" && STATUTS.has(s) ? s : null;
}

/** Côté des pentures d'une porte s'il est connu. */
export function charniereDe(e: ElementSaisie): CoinMur | null {
  const c = (e as ElementEtendu).charniere;
  return c === "DEBUT" || c === "FIN" ? c : null;
}

export function ouvreVersDe(e: ElementSaisie): "INTERIEUR" | "EXTERIEUR" | null {
  const o = (e as ElementEtendu).ouvreVers;
  return o === "INTERIEUR" || o === "EXTERIEUR" ? o : null;
}

export const plus = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];
export const moins = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
export const fois = (a: Point, k: number): Point => [a[0] * k, a[1] * k];
export const scalaire = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1];
export const longueur = (a: Point): number => Math.hypot(a[0], a[1]);
export function unitaire(a: Point): Point {
  const l = longueur(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l] : [1, 0];
}

/** Angle normalisé dans [0, 360). */
export const normeDeg = (d: number): number => ((d % 360) + 360) % 360;

/** Aire signée (shoelace) : positive = contour parcouru dans le sens HORAIRE à l'écran (y vers le bas). */
export function aireSignee(pts: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** Point dans un polygone (règle pair-impair) ; un point exactement sur le bord peut tomber d'un côté ou de l'autre. */
export function pointDansPolygone(p: Point, poly: readonly Point[]): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

/** Centre de gravité d'un polygone (repli : moyenne des sommets si l'aire est nulle). */
export function centroide(pts: readonly Point[]): Point {
  const a = aireSignee(pts);
  if (Math.abs(a) < 1e-6) {
    const n = pts.length || 1;
    return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const k = p[0] * q[1] - q[0] * p[1];
    cx += (p[0] + q[0]) * k;
    cy += (p[1] + q[1]) * k;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

export interface Bornes { minX: number; minY: number; maxX: number; maxY: number }

export function bornesDe(pts: readonly Point[]): Bornes {
  if (!pts.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** Génère un identifiant UUID v4 (crypto du navigateur / de Node si présent, sinon tirage simple). */
export function uuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const h = "0123456789abcdef";
  let s = "";
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) s += "-";
    else if (i === 14) s += "4";
    else if (i === 19) s += h[8 + Math.floor(Math.random() * 4)];
    else s += h[Math.floor(Math.random() * 16)];
  }
  return s;
}
