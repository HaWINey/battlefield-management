/**
 * PLAN IMPORTÉ (image, PDF rendu en image, DXF) — module PUR. Plan mesures-reekon, § 4.7.
 *
 * Un plan d'architecte ou un croquis numérisé sert de fond : on le met à l'échelle sur UNE cote connue
 * (deux points touchés + la vraie longueur), on trace le contour de la pièce point par point, ce qui
 * donne les murs (longueur + cap) ; puis on vérifie au ruban : « plan contre réel », mur par mur.
 *
 * Repère du plan : celui de l'image (x vers la droite, y vers le BAS), en pixels de l'image ; un DXF
 * (y vers le haut) est retourné en y vers le bas par `traitsDxf` / `pointsAccroche`.
 *
 * Lecteur DXF minimal, PUR, sans dépendance : entités LINE, LWPOLYLINE (bombés compris), ARC, CIRCLE de
 * la section ENTITIES d'un DXF ASCII ; unités lues dans $INSUNITS. Le reste est compté, pas lu.
 */

import { TOLERANCE_ECART_MM } from "../moteur";
import { distance, mursDepuisCoins, type MursDepuisCoins, type OptionsMurs, type Point } from "./commun";

// ── Échelle ──────────────────────────────────────────────────────────────────────────────────────

export interface Echelle {
  /** Millimètres réels par unité du plan (pixel de l'image, unité du DXF). */
  mmParUnite: number;
}

/** Échelle tirée d'une cote connue : deux points du plan et leur vraie distance. null si les points se confondent. */
export function echelleDepuisCote(a: Point, b: Point, vraieMm: number): Echelle | null {
  const d = distance(a, b);
  if (!(d > 0.5) || !(vraieMm > 0)) return null;
  return { mmParUnite: vraieMm / d };
}

/** Point du plan → mm (même repère, y vers le bas). */
export const versMm = (p: Point, e: Echelle): Point => [p[0] * e.mmParUnite, p[1] * e.mmParUnite];

/** Longueur réelle (mm) entre deux points du plan. */
export const longueurMm = (a: Point, b: Point, e: Echelle): number => distance(a, b) * e.mmParUnite;

/**
 * Contour tracé sur le plan (points touchés dans l'ordre, sans répéter le premier) → murs de la fiche.
 * Par défaut le contour n'est PAS tourné (le plan a déjà son orientation) ; un plan numérisé un peu de
 * travers se redresse avec `{ redresser: true }`.
 */
export function contourEnMurs(points: Point[], e: Echelle, o: OptionsMurs = {}): MursDepuisCoins | null {
  return mursDepuisCoins(points.map((p) => versMm(p, e)), { redresser: false, ...o });
}

// ── Plan contre réel ─────────────────────────────────────────────────────────────────────────────

export type Verdict = "concorde" | "petit-ecart" | "ecart" | "a-mesurer";

export interface LigneComparaison {
  index: number;
  planMm: number;
  reelMm: number | null;
  /** Réel − plan (mm) ; positif = le mur réel est plus long que sur le plan. */
  ecartMm: number | null;
  verdict: Verdict;
}

export interface ComparaisonPlan {
  lignes: LigneComparaison[];
  /** Le plan semble entier mis à une mauvaise échelle (toutes les cotes décalées du même pourcentage). */
  echelleDouteuse: { facteur: number; pourcent: number } | null;
  resume: Record<Verdict, number>;
}

export interface OptionsComparaison {
  /** Sous cet écart : concorde (défaut TOLERANCE_ECART_MM). */
  toleranceMm?: number;
  /** Sous cet écart (ou 1 % du mur) : petit écart (défaut 25 mm, environ 1 po). */
  petitEcartMm?: number;
}

/** Mur par mur : cote du plan, cote mesurée, écart, verdict. */
export function comparerPlanReel(planMm: number[], reelMm: (number | null)[], o: OptionsComparaison = {}): ComparaisonPlan {
  const tol = o.toleranceMm ?? TOLERANCE_ECART_MM;
  const petit = o.petitEcartMm ?? 25;
  const lignes = planMm.map((p, index): LigneComparaison => {
    const r = reelMm[index] ?? null;
    if (r === null) return { index, planMm: Math.round(p), reelMm: null, ecartMm: null, verdict: "a-mesurer" };
    const e = Math.round(r - p);
    const verdict: Verdict = Math.abs(e) <= tol ? "concorde" : Math.abs(e) <= Math.max(petit, 0.01 * p) ? "petit-ecart" : "ecart";
    return { index, planMm: Math.round(p), reelMm: r, ecartMm: e, verdict };
  });
  const ratios = lignes.filter((l) => l.reelMm !== null && l.planMm > 300).map((l) => l.reelMm! / l.planMm).sort((a, b) => a - b);
  let echelleDouteuse: ComparaisonPlan["echelleDouteuse"] = null;
  if (ratios.length >= 3) {
    const facteur = ratios[Math.floor(ratios.length / 2)];
    const serres = ratios.every((x) => Math.abs(x - facteur) <= 0.005 * facteur);
    if (serres && Math.abs(facteur - 1) > 0.01) echelleDouteuse = { facteur, pourcent: Math.round((facteur - 1) * 1000) / 10 };
  }
  const resume: Record<Verdict, number> = { concorde: 0, "petit-ecart": 0, ecart: 0, "a-mesurer": 0 };
  for (const l of lignes) resume[l.verdict]++;
  return { lignes, echelleDouteuse, resume };
}

// ── Lecteur DXF ──────────────────────────────────────────────────────────────────────────────────

export type EntiteDxf =
  | { genre: "ligne"; a: Point; b: Point; calque: string }
  /** `bombes[i]` = bombé du segment i → i + 1 (0 = droit ; 1 = demi-cercle dans le sens antihoraire). */
  | { genre: "polyligne"; points: Point[]; bombes: number[]; fermee: boolean; calque: string }
  /** Angles en degrés, sens antihoraire (repère du DXF, y vers le haut). */
  | { genre: "arc"; centre: Point; rayon: number; debutDeg: number; finDeg: number; calque: string }
  | { genre: "cercle"; centre: Point; rayon: number; calque: string };

export interface Dxf {
  /** Code $INSUNITS (null = absent). */
  unitesCode: number | null;
  /** mm par unité du dessin selon $INSUNITS ; null = inconnu (il faudra donner l'échelle). */
  mmParUnite: number | null;
  entites: EntiteDxf[];
  /** Entités d'autres sortes (texte, cotes, blocs…), laissées de côté. */
  ignorees: number;
}

/** $INSUNITS → mm par unité (pouces, pieds, mm, cm, m, décimètres). */
export const MM_PAR_INSUNITS: Readonly<Record<number, number>> = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 14: 100 };

/** Taille maximale lue (un plan de maison en DXF ASCII tient en quelques Mo). */
export const DXF_TAILLE_MAX = 20 * 1024 * 1024;
export const DXF_ENTITES_MAX = 50_000;

/** Lit un DXF ASCII ; null si ce n'est pas un DXF lisible (binaire, autre format, trop gros). */
export function lireDxf(texte: string): Dxf | null {
  if (!texte || texte.length > DXF_TAILLE_MAX || texte.startsWith("AutoCAD Binary DXF")) return null;
  const lignes = texte.split(/\r\n|\r|\n/);
  const paires: [number, string][] = [];
  for (let i = 0; i + 1 < lignes.length; i += 2) {
    const code = Number(lignes[i].trim());
    if (!Number.isInteger(code)) return null;
    paires.push([code, lignes[i + 1].trim()]);
  }
  if (!paires.some(([c, v]) => c === 0 && v === "SECTION")) return null;

  let unitesCode: number | null = null;
  const entites: EntiteDxf[] = [];
  let ignorees = 0;
  let section = "";
  let k = 0;
  const num = (v: string) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  while (k < paires.length) {
    const [code, valeur] = paires[k];
    if (code === 0 && valeur === "SECTION") { section = paires[k + 1]?.[0] === 2 ? paires[k + 1][1] : ""; k += 2; continue; }
    if (code === 0 && valeur === "ENDSEC") { section = ""; k++; continue; }
    if (code === 0 && valeur === "EOF") break;
    if (section === "HEADER" && code === 9 && valeur === "$INSUNITS") {
      const v = paires[k + 1];
      if (v && v[0] === 70) unitesCode = Math.trunc(num(v[1]));
      k += 2;
      continue;
    }
    if (section === "ENTITIES" && code === 0) {
      // Une entité : ses paires jusqu'au prochain code 0.
      const type = valeur;
      const champs: [number, string][] = [];
      k++;
      while (k < paires.length && paires[k][0] !== 0) champs.push(paires[k++]);
      if (entites.length >= DXF_ENTITES_MAX) { ignorees++; continue; }
      const premier = (c: number) => { const p = champs.find(([x]) => x === c); return p ? num(p[1]) : 0; };
      const calque = champs.find(([x]) => x === 8)?.[1] ?? "0";
      if (type === "LINE") entites.push({ genre: "ligne", a: [premier(10), premier(20)], b: [premier(11), premier(21)], calque });
      else if (type === "CIRCLE") entites.push({ genre: "cercle", centre: [premier(10), premier(20)], rayon: Math.abs(premier(40)), calque });
      else if (type === "ARC") entites.push({ genre: "arc", centre: [premier(10), premier(20)], rayon: Math.abs(premier(40)), debutDeg: premier(50), finDeg: premier(51), calque });
      else if (type === "LWPOLYLINE") {
        const points: Point[] = [], bombes: number[] = [];
        let x: number | null = null;
        for (const [c, v] of champs) {
          if (c === 10) x = num(v);
          else if (c === 20 && x !== null) { points.push([x, num(v)]); bombes.push(0); x = null; }
          else if (c === 42 && bombes.length) bombes[bombes.length - 1] = num(v);
        }
        if (points.length >= 2) entites.push({ genre: "polyligne", points, bombes, fermee: (Math.trunc(premier(70)) & 1) === 1, calque });
        else ignorees++;
      } else ignorees++;
      continue;
    }
    k++;
  }
  return { unitesCode, mmParUnite: unitesCode !== null ? MM_PAR_INSUNITS[unitesCode] ?? null : null, entites, ignorees };
}

/** Arc du point p au point q selon un bombé (repère du DXF, y vers le haut) : points intermédiaires. */
export function pointsBombe(p: Point, q: Point, bombe: number, pasDeg = 10): Point[] {
  if (Math.abs(bombe) < 1e-9) return [p, q];
  const c = distance(p, q);
  if (c < 1e-12) return [p, q];
  const theta = 4 * Math.atan(bombe); // angle balayé, + = antihoraire
  const u: Point = [(q[0] - p[0]) / c, (q[1] - p[1]) / c];
  const n: Point = [-u[1], u[0]]; // à gauche de p → q (y vers le haut)
  const d = c / 2 / Math.tan(theta / 2);
  const C: Point = [(p[0] + q[0]) / 2 + n[0] * d, (p[1] + q[1]) / 2 + n[1] * d];
  const R = distance(C, p);
  const a0 = Math.atan2(p[1] - C[1], p[0] - C[0]);
  const nb = Math.max(2, Math.ceil(Math.abs(theta) / ((pasDeg * Math.PI) / 180)));
  const pts: Point[] = [];
  for (let i = 0; i <= nb; i++) {
    const a = a0 + (theta * i) / nb;
    pts.push(i === nb ? q : [C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)]);
  }
  return pts;
}

function pointsArc(centre: Point, rayon: number, debutDeg: number, balayageDeg: number, pasDeg: number): Point[] {
  const nb = Math.max(2, Math.ceil(Math.abs(balayageDeg) / pasDeg));
  return Array.from({ length: nb + 1 }, (_, i) => {
    const a = ((debutDeg + (balayageDeg * i) / nb) * Math.PI) / 180;
    return [centre[0] + rayon * Math.cos(a), centre[1] + rayon * Math.sin(a)] as Point;
  });
}

const ecran = (p: Point): Point => [p[0], -p[1]];

/** Traits à dessiner (repère écran : y vers le bas), arcs et cercles découpés en petits segments. */
export function traitsDxf(dxf: Dxf, pasDeg = 10): Point[][] {
  const traits: Point[][] = [];
  for (const e of dxf.entites) {
    if (e.genre === "ligne") traits.push([e.a, e.b]);
    else if (e.genre === "cercle") traits.push(pointsArc(e.centre, e.rayon, 0, 360, pasDeg));
    else if (e.genre === "arc") {
      let bal = e.finDeg - e.debutDeg;
      while (bal <= 0) bal += 360;
      while (bal > 360) bal -= 360;
      traits.push(pointsArc(e.centre, e.rayon, e.debutDeg, bal, pasDeg));
    } else {
      const pts: Point[] = [e.points[0]];
      const n = e.points.length;
      const segments = e.fermee ? n : n - 1;
      for (let i = 0; i < segments; i++) pts.push(...pointsBombe(e.points[i], e.points[(i + 1) % n], e.bombes[i] ?? 0, pasDeg).slice(1));
      traits.push(pts);
    }
  }
  return traits.map((t) => t.map(ecran));
}

/** Points où accrocher le doigt (bouts de lignes, sommets, centres), repère écran. */
export function pointsAccroche(dxf: Dxf): Point[] {
  const pts: Point[] = [];
  for (const e of dxf.entites) {
    if (e.genre === "ligne") pts.push(e.a, e.b);
    else if (e.genre === "polyligne") pts.push(...e.points);
    else if (e.genre === "cercle") pts.push(e.centre);
    else {
      const a = (d: number): Point => [e.centre[0] + e.rayon * Math.cos((d * Math.PI) / 180), e.centre[1] + e.rayon * Math.sin((d * Math.PI) / 180)];
      pts.push(a(e.debutDeg), a(e.finDeg), e.centre);
    }
  }
  return pts.map(ecran);
}

/** Le point d'accroche le plus proche à moins de `rayon`, sinon le point lui-même. */
export function accrocher(p: Point, points: Point[], rayon: number): Point {
  let best: Point = p, d = rayon;
  for (const q of points) {
    const x = distance(p, q);
    if (x <= d) { d = x; best = q; }
  }
  return best;
}

/** Boîte englobante de traits ; null s'il n'y en a pas. */
export function bornesTraits(traits: Point[][]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let b: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  for (const t of traits) for (const [x, y] of t) {
    if (!b) b = { minX: x, minY: y, maxX: x, maxY: y };
    else { b.minX = Math.min(b.minX, x); b.minY = Math.min(b.minY, y); b.maxX = Math.max(b.maxX, x); b.maxY = Math.max(b.maxY, y); }
  }
  return b;
}
