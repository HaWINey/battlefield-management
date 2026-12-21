/**
 * Relevé par LIGNE DE BASE + DÉCALAGES — module PUR. Plan mesures-reekon, § 4.4.
 *
 * Pour un mur courbe ou irrégulier (vieux mur de pierre, baie arrondie) : on tend une ligne (cordeau,
 * laser au sol) d'un bout à l'autre du mur, de longueur connue, puis on mesure tous les X po la distance
 * PERPENDICULAIRE entre la ligne et le mur. On obtient le profil du mur, qu'on résume :
 *   • en ARC (corde + flèche) — le format des murs courbes de la fiche (MurSaisie.flecheMm) — avec l'écart
 *     maximal entre l'arc et les points relevés ;
 *   • ou en SEGMENTS droits (simplification de Douglas-Peucker à une tolérance donnée) : un mur à redans.
 * Plus l'aire que le mur ajoute à la pièce (ou lui retire) par rapport à la corde.
 *
 * Repère LOCAL du profil : x le long de la ligne, depuis son début (le coin GAUCHE vu de l'intérieur face
 * au mur, comme le début d'un mur de la fiche) ; y = décalage, POSITIF vers l'extérieur de la pièce
 * (derrière la ligne), comme la flèche d'un mur courbe (positive = bombé vers l'extérieur).
 */

import { arcDeMur, capDuMur, directionDuCap } from "../forme";
import type { FicheSaisie, MurSaisie } from "../types";
import { detacherElement, distance, ecartAngle, norme, RAD, type MurReleve, type Point } from "./commun";

export interface Decalage {
  /** Distance depuis le début de la ligne (mm). */
  positionMm: number;
  /** Distance perpendiculaire de la ligne au mur (mm) ; positive = le mur est derrière la ligne (vers l'extérieur). */
  decalageMm: number;
}

/** Positions régulières le long d'une ligne de `longueurMm`, tous les `pasMm`, bout compris. */
export function positionsRegulieres(longueurMm: number, pasMm: number): number[] {
  if (!(longueurMm > 0) || !(pasMm > 0)) return [];
  const p: number[] = [];
  for (let x = 0; x < longueurMm - 0.5; x += pasMm) p.push(Math.round(x));
  p.push(Math.round(longueurMm));
  return p;
}

/** Ce qui empêche le calcul (en clair), ou null. */
export function problemeDecalages(points: Decalage[]): string | null {
  if (points.length < 3) return "Il faut au moins trois décalages (les deux bouts et un au milieu).";
  if (points.some((p) => !Number.isFinite(p.positionMm) || !Number.isFinite(p.decalageMm))) return "Un décalage n'est pas un nombre.";
  for (let i = 1; i < points.length; i++) if (points[i].positionMm <= points[i - 1].positionMm) return "Les décalages doivent suivre la ligne, du début vers la fin.";
  if (points[points.length - 1].positionMm - points[0].positionMm < 100) return "Ligne trop courte.";
  return null;
}

// ── Arc (corde + flèche) ─────────────────────────────────────────────────────────────────────────

export interface ArcAjuste {
  /** Corde entre le premier et le dernier point du profil (mm). */
  cordeMm: number;
  /** Flèche au milieu de la corde (mm, signée : positive = bombé vers l'extérieur). */
  flecheMm: number;
  rayonMm: number | null;
  /** Plus grand écart entre l'arc et un point relevé (mm). */
  ecartMaxMm: number;
  /** Écart quadratique moyen (mm). */
  ecartMoyenMm: number;
  /** Longueur de l'arc (développée) (mm). */
  longueurArcMm: number;
}

/** Distance (non signée) de chaque point à l'arc de corde E0–E1 et de flèche `s`. */
function ecartsArc(pts: Point[], E0: Point, E1: Point, s: number): number[] {
  const c = distance(E0, E1);
  const u: Point = [(E1[0] - E0[0]) / c, (E1[1] - E0[1]) / c];
  const nrm: Point = [-u[1], u[0]]; // vers +y local = vers l'extérieur
  if (Math.abs(s) < 0.01) return pts.map((p) => Math.abs((p[0] - E0[0]) * nrm[0] + (p[1] - E0[1]) * nrm[1]));
  const R = (c * c) / (8 * Math.abs(s)) + Math.abs(s) / 2;
  const M: Point = [(E0[0] + E1[0]) / 2, (E0[1] + E1[1]) / 2];
  const k = s - Math.sign(s) * R;
  const centre: Point = [M[0] + nrm[0] * k, M[1] + nrm[1] * k];
  return pts.map((p) => Math.abs(distance(p, centre) - R));
}

/**
 * Meilleur arc passant par les deux bouts du profil (ils sont les coins du mur) : la flèche qui rend
 * minimale la somme des carrés des écarts (balayage, puis section dorée).
 */
export function ajusterArc(profil: Point[]): ArcAjuste | null {
  if (profil.length < 3) return null;
  const E0 = profil[0], E1 = profil[profil.length - 1];
  const c = distance(E0, E1);
  if (c < 1) return null;
  const milieu = profil.slice(1, -1);
  const f = (s: number) => ecartsArc(milieu, E0, E1, s).reduce((t, e) => t + e * e, 0);
  const max = c / 2;
  const N = 400;
  let best = 0, fb = f(0);
  for (let k = 0; k <= N; k++) {
    const s = -max + (2 * max * k) / N;
    const v = f(s);
    if (v < fb) { fb = v; best = s; }
  }
  let a = Math.max(-max, best - (2 * max) / N), b = Math.min(max, best + (2 * max) / N);
  const g = (Math.sqrt(5) - 1) / 2;
  let x1 = b - g * (b - a), x2 = a + g * (b - a), f1 = f(x1), f2 = f(x2);
  for (let it = 0; it < 80 && b - a > 0.01; it++) {
    if (f1 < f2) { b = x2; x2 = x1; f2 = f1; x1 = b - g * (b - a); f1 = f(x1); }
    else { a = x1; x1 = x2; f1 = f2; x2 = a + g * (b - a); f2 = f(x2); }
  }
  let s = (a + b) / 2;
  if (f(0) <= f(s) + 1e-9) s = 0;
  const ecarts = ecartsArc(profil, E0, E1, s);
  const arc = arcDeMur(c, s);
  return {
    cordeMm: c,
    flecheMm: s,
    rayonMm: arc.rayonMm,
    ecartMaxMm: Math.max(...ecarts),
    ecartMoyenMm: Math.sqrt(ecarts.reduce((t, e) => t + e * e, 0) / ecarts.length),
    longueurArcMm: arc.longueurMm,
  };
}

// ── Segments (Douglas-Peucker) ───────────────────────────────────────────────────────────────────

function distanceSegment(p: Point, a: Point, b: Point): number {
  const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  if (L2 === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2));
  return distance(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
}

/** Garde le moins de points possible sans s'écarter du profil de plus de `toleranceMm`. */
export function simplifier(profil: Point[], toleranceMm: number): Point[] {
  if (profil.length <= 2) return profil.slice();
  const garde = new Array<boolean>(profil.length).fill(false);
  garde[0] = garde[profil.length - 1] = true;
  const pile: [number, number][] = [[0, profil.length - 1]];
  while (pile.length) {
    const [i, j] = pile.pop()!;
    let dMax = -1, k = -1;
    for (let m = i + 1; m < j; m++) {
      const d = distanceSegment(profil[m], profil[i], profil[j]);
      if (d > dMax) { dMax = d; k = m; }
    }
    if (k >= 0 && dMax > toleranceMm) { garde[k] = true; pile.push([i, k], [k, j]); }
  }
  return profil.filter((_, i) => garde[i]);
}

/** Plus grand écart entre le profil et sa version simplifiée (mm). */
export function ecartSimplification(profil: Point[], garde: Point[]): number {
  let max = 0;
  for (const p of profil) {
    let d = Infinity;
    for (let i = 0; i + 1 < garde.length; i++) d = Math.min(d, distanceSegment(p, garde[i], garde[i + 1]));
    max = Math.max(max, d === Infinity ? 0 : d);
  }
  return max;
}

/**
 * Points du profil (repère local) → murs de la fiche (longueur + cap). La corde (premier → dernier point)
 * prend le cap `capMurDeg` du mur remplacé : les segments gardent leur angle par rapport à elle.
 */
export function segmentsEnMurs(points: Point[], capMurDeg: number): MurReleve[] {
  if (points.length < 2) return [];
  const E0 = points[0], E1 = points[points.length - 1];
  // Repère local : y vers l'extérieur = à GAUCHE du sens de parcours à l'écran → angle écran = atan2(−dy, dx).
  const capCordeLocal = Math.atan2(-(E1[1] - E0[1]), E1[0] - E0[0]) / RAD;
  const murs: MurReleve[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    const L = distance(a, b);
    if (L < 0.5) continue;
    const cap = norme(capMurDeg + Math.atan2(-(b[1] - a[1]), b[0] - a[0]) / RAD - capCordeLocal);
    const cardinal = norme(Math.round(cap / 90) * 90);
    const equerre = Math.abs(ecartAngle(cap, cardinal)) < 0.05;
    murs.push({ longueurMm: Math.max(1, Math.round(L)), cap: equerre ? cardinal : Math.round(cap * 100) / 100, equerre });
  }
  return murs;
}

// ── Analyse complète ─────────────────────────────────────────────────────────────────────────────

/** Aire (mm²) entre la corde et le profil : positive = le mur AJOUTE à la pièce (bombé vers l'extérieur). */
export function aireSousProfil(profil: Point[]): number {
  let s = 0;
  for (let i = 0; i < profil.length; i++) {
    const a = profil[i], b = profil[(i + 1) % profil.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s === 0 ? 0 : -s / 2;
}

export interface ResultatDecalages {
  /** Profil du mur (repère local, mm). */
  profil: Point[];
  /** Corde du mur (premier → dernier point), mm. */
  cordeMm: number;
  /** Longueur du profil (développée, mm) : plinthes, moulures. */
  longueurProfilMm: number;
  /** Aire entre la corde et le profil relevé (mm², + = ajoutée à la pièce). */
  aireMm2: number;
  arc: ArcAjuste | null;
  /** Aire du segment de l'arc ajusté (mm², + = ajoutée). */
  aireArcMm2: number;
}

export function analyserDecalages(points: Decalage[]): ResultatDecalages | null {
  if (problemeDecalages(points)) return null;
  const profil = points.map((p): Point => [p.positionMm, p.decalageMm]);
  const arc = ajusterArc(profil);
  const longueurProfilMm = profil.slice(1).reduce((t, p, i) => t + distance(profil[i], p), 0);
  const aireArcMm2 = arc ? Math.sign(arc.flecheMm) * arcDeMur(arc.cordeMm, arc.flecheMm).aireMm2 : 0;
  return { profil, cordeMm: distance(profil[0], profil[profil.length - 1]), longueurProfilMm, aireMm2: aireSousProfil(profil), arc, aireArcMm2 };
}

// ── Pose dans la fiche ───────────────────────────────────────────────────────────────────────────

/** Le mur devient courbe : longueur = la corde, flèche signée (mm entiers). */
export function appliquerArc(fiche: FicheSaisie, murRef: string, arc: Pick<ArcAjuste, "cordeMm" | "flecheMm">): FicheSaisie {
  const fleche = Math.round(arc.flecheMm);
  return {
    ...fiche,
    murs: fiche.murs.map((m) => (m.ref === murRef ? { ...m, longueur: { mm: Math.round(arc.cordeMm), etat: "CONFIRMEE" }, flecheMm: fleche === 0 ? null : fleche } : m)),
  };
}

/**
 * Le mur devient une suite de murs droits (mur à redans). Le premier segment garde la référence du mur
 * (ses photos, ses propriétés, les diagonales qui partent de son coin) ; ses ouvertures restent si elles
 * tiennent dans le premier segment, sinon elles sont détachées (à replacer). null si le mur n'existe pas.
 */
export function remplacerMurParSegments(fiche: FicheSaisie, murRef: string, segments: MurReleve[], nouvelleRef: () => string): FicheSaisie | null {
  const i = fiche.murs.findIndex((m) => m.ref === murRef);
  if (i < 0 || segments.length === 0) return null;
  const mur = fiche.murs[i];
  const nouveaux: MurSaisie[] = segments.map((s, k) => ({
    ...(k === 0 ? mur : { genre: mur.genre, statut: mur.statut, nature: mur.nature, epaisseur: mur.epaisseur, hauteur: mur.hauteur }),
    ref: k === 0 ? mur.ref : nouvelleRef(),
    nom: k === 0 ? mur.nom ?? null : mur.nom ? `${mur.nom} (${k + 1})` : null,
    note: k === 0 ? mur.note ?? null : null,
    direction: directionDuCap(s.cap),
    longueur: { mm: s.longueurMm, etat: "CONFIRMEE" },
    cap: s.equerre ? null : s.cap,
    capFixe: !s.equerre,
    flecheMm: null,
  }));
  const L0 = segments[0].longueurMm;
  return {
    ...fiche,
    murs: [...fiche.murs.slice(0, i), ...nouveaux, ...fiche.murs.slice(i + 1)],
    elements: fiche.elements.map((e) => {
      if (e.murRef !== murRef) return e;
      const fin = (e.position.mm ?? Infinity) + (e.largeur.mm ?? 0);
      return fin <= L0 ? e : detacherElement(e);
    }),
  };
}

/** Cap du mur de la fiche (pour `segmentsEnMurs`). */
export function capMurFiche(m: Pick<MurSaisie, "cap" | "direction">): number {
  return capDuMur(m);
}
