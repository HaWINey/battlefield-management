/**
 * Espace au sol d'une pièce pour les vérifications (lot F) — PUR.
 * Bâti sur le plan 2D (lib/fiches/geometrie.ts, calculerPlan) : murs et éléments en mm, x vers l'est, y vers le sud.
 *
 * On ne se sert QUE de ce qui est placé pour de vrai : un élément dont la position est schématique (posé au hasard
 * sur son mur faute de mesure) n'est pas un obstacle fiable ; il est rapporté comme mesure manquante par l'appelant.
 */

import { calculerPlan, type ElementCalcule, type MurCalcule, type PlanCalcule, type Point } from "../geometrie";
import type { FicheSaisie, TypeElementPiece } from "../types";

/** Éléments qui occupent le plancher (on ne peut pas passer à travers). */
export const AU_SOL: ReadonlySet<TypeElementPiece> = new Set([
  "ARMOIRE_BASSE", "GARDE_MANGER", "ILOT", "PENINSULE", "EVIER", "LAVE_VAISSELLE", "CUISINIERE", "REFRIGERATEUR",
  "BAIN", "DOUCHE", "VANITE", "TOILETTE", "LINGERIE", "COLONNE", "GAINE", "ESCALIER", "PLATEFORME", "RADIATEUR",
]);

export interface Segment { a: Point; b: Point; /** « mur:<ref> » ou « element:<ref> ». */ source: string; libelle: string }

export interface Espace {
  plan: PlanCalcule;
  /** Segments qui arrêtent un passage : murs (sauf limites ouvertes) et contours des éléments au sol placés. */
  segments: Segment[];
  /** Éléments utilisables (position réelle). */
  places: ElementCalcule[];
  /** Éléments au sol dont la position n'est que schématique. */
  schematiques: ElementCalcule[];
}

export function construireEspace(fiche: FicheSaisie, plan: PlanCalcule = calculerPlan(fiche)): Espace {
  const segments: Segment[] = [];
  plan.murs.forEach((m, i) => {
    if (fiche.murs[i]?.genre === "OUVERT") return;
    segments.push({ a: m.debut, b: m.fin, source: `mur:${m.ref}`, libelle: m.nom });
  });
  const places: ElementCalcule[] = [];
  const schematiques: ElementCalcule[] = [];
  for (const e of plan.elements) {
    if (e.etatPosition === "SCHEMATIQUE") { if (AU_SOL.has(e.type)) schematiques.push(e); continue; }
    places.push(e);
    if (!AU_SOL.has(e.type) || e.enHauteur) continue;
    for (let k = 0; k < 4; k++) segments.push({ a: e.coins[k], b: e.coins[(k + 1) % 4], source: `element:${e.ref}`, libelle: e.libelle });
  }
  return { plan, segments, places, schematiques };
}

const sous = (p: Point, q: Point): Point => [p[0] - q[0], p[1] - q[1]];
const croix = (p: Point, q: Point) => p[0] * q[1] - p[1] * q[0];
export const distance = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);
export const milieu = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
export const avance = (p: Point, d: Point, k: number): Point => [p[0] + d[0] * k, p[1] + d[1] * k];

/** Premier obstacle touché par un rayon (origine, direction unitaire) ; `ignorer` = sources à ne pas compter. */
export function lancerRayon(segments: Segment[], origine: Point, dir: Point, ignorer: ReadonlySet<string> = new Set(), maxMm = 20_000): { mm: number; segment: Segment } | null {
  let best: { mm: number; segment: Segment } | null = null;
  for (const s of segments) {
    if (ignorer.has(s.source)) continue;
    const e = sous(s.b, s.a);
    const den = croix(dir, e);
    if (Math.abs(den) < 1e-9) continue; // parallèle
    const w = sous(s.a, origine);
    const t = croix(w, e) / den; // distance le long du rayon
    const u = croix(w, dir) / den; // fraction le long du segment
    if (t > 0.5 && t <= maxMm && u >= -1e-6 && u <= 1 + 1e-6 && (!best || t < best.mm)) best = { mm: t, segment: s };
  }
  return best;
}

/**
 * Dégagement devant un bord (p → q), vers la direction `dir` : la plus petite distance libre mesurée en plusieurs
 * points du bord (l'allée est aussi étroite que son point le plus étroit). null = rien devant (pièce ouverte).
 */
export function degagementDevant(segments: Segment[], p: Point, q: Point, dir: Point, ignorer: ReadonlySet<string>, echantillons = 7): { mm: number; segment: Segment } | null {
  let pire: { mm: number; segment: Segment } | null = null;
  for (let k = 0; k < echantillons; k++) {
    // On évite les bouts exacts (un coin qui touche un mur voisin donnerait 0).
    const f = (k + 0.5) / echantillons;
    const o: Point = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    const r = lancerRayon(segments, o, dir, ignorer);
    if (r && (!pire || r.mm < pire.mm)) pire = r;
  }
  return pire;
}

/** Normale unitaire extérieure d'un bord d'un rectangle (coins dans l'ordre), vue depuis son centre. */
export function normaleExterieure(coins: Point[], k: number): Point {
  const a = coins[k], b = coins[(k + 1) % coins.length];
  const L = distance(a, b) || 1;
  let n: Point = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
  const c: Point = [coins.reduce((s, p) => s + p[0], 0) / coins.length, coins.reduce((s, p) => s + p[1], 0) / coins.length];
  const m = milieu(a, b);
  if ((m[0] - c[0]) * n[0] + (m[1] - c[1]) * n[1] < 0) n = [-n[0], -n[1]];
  return n;
}

/** Point le plus proche d'un segment, et sa distance. */
export function distancePointSegment(p: Point, a: Point, b: Point): number {
  const ab = sous(b, a);
  const L2 = ab[0] * ab[0] + ab[1] * ab[1];
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L2));
  return distance(p, [a[0] + ab[0] * t, a[1] + ab[1] * t]);
}

/** Le segment [p, q] traverse-t-il le rectangle (coins dans l'ordre) ? */
export function segmentCoupeRectangle(p: Point, q: Point, coins: Point[]): boolean {
  const dedans = (x: Point) => {
    let signe = 0;
    for (let k = 0; k < coins.length; k++) {
      const c = croix(sous(coins[(k + 1) % coins.length], coins[k]), sous(x, coins[k]));
      if (Math.abs(c) < 1e-9) continue;
      if (signe === 0) signe = Math.sign(c);
      else if (Math.sign(c) !== signe) return false;
    }
    return true;
  };
  if (dedans(p) || dedans(q)) return true;
  for (let k = 0; k < coins.length; k++) {
    const a = coins[k], b = coins[(k + 1) % coins.length];
    const d1 = croix(sous(q, p), sous(a, p)), d2 = croix(sous(q, p), sous(b, p));
    const d3 = croix(sous(b, a), sous(p, a)), d4 = croix(sous(b, a), sous(q, a));
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  }
  return false;
}

/** Bord « devant » d'un élément posé sur un mur (côté pièce) et sa normale vers la pièce. */
export function devantDe(e: ElementCalcule, mur: MurCalcule): { p: Point; q: Point; dir: Point } {
  return { p: e.coins[3], q: e.coins[2], dir: mur.normale };
}

/** Centre du bord avant d'un élément (évier, cuisinière, frigo) : point de travail du triangle. */
export function pointDeTravail(e: ElementCalcule): Point {
  return e.murRef ? milieu(e.coins[2], e.coins[3]) : [(e.coins[0][0] + e.coins[2][0]) / 2, (e.coins[0][1] + e.coins[2][1]) / 2];
}
