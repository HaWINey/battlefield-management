/**
 * Méthodes de relevé avancées (lot E) — outils communs, module PUR (aucune dépendance React ni Prisma).
 *
 * Repère : celui des fiches (lib/fiches/geometrie.ts, moteur.ts) : millimètres, x vers l'est, y vers le SUD
 * (comme l'écran) ; cap en degrés, 0 = est, 90 = sud, sens horaire à l'écran ; murs parcourus en sens
 * horaire, intérieur à DROITE ; coin i = début du mur i.
 *
 * Toute méthode (deux stations, plan importé…) finit par un contour de coins : `mursDepuisCoins` le
 * remet en sens horaire, le redresse sur les points cardinaux, puis en tire les murs (longueur + cap) ;
 * `versMursSaisie` et `remplacerMurs` les posent dans la fiche avec ses conventions.
 */

import { TOLERANCE_ECART_MM } from "../moteur";
import { directionDuCap } from "../forme";
import { NON_MESUREE, type ElementSaisie, type EtatMesure, type FicheSaisie, type MurSaisie } from "../types";

export type Point = [number, number];

export const RAD = Math.PI / 180;
export const norme = (deg: number): number => ((deg % 360) + 360) % 360;
/** Écart signé entre deux angles (degrés), ramené à ]−180, 180]. */
export const ecartAngle = (a: number, b: number): number => { const d = norme(a - b); return d > 180 ? d - 360 : d; };
export const distance = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Aire signée (mm²) : > 0 = sens horaire à l'écran (y vers le bas). */
export function aireSignee(c: Point[]): number {
  let s = 0;
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** Contour en sens horaire, en gardant le même premier coin. */
export function enSensHoraire(c: Point[]): { coins: Point[]; inverse: boolean } {
  if (c.length < 3 || aireSignee(c) >= 0) return { coins: c.slice(), inverse: false };
  return { coins: [c[0], ...c.slice(1).reverse()], inverse: true };
}

/** Cap (degrés, 0–360) du segment a → b. */
export function capDe(a: Point, b: Point): number {
  return norme(Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD);
}

/** Rotation (degrés) qui aligne le mieux les murs sur les points cardinaux (moyenne circulaire de 4 × cap, pondérée par la longueur). */
export function rotationCardinale(c: Point[]): number {
  let s = 0, k = 0;
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    const L = distance(a, b);
    const t = 4 * Math.atan2(b[1] - a[1], b[0] - a[0]);
    s += L * Math.sin(t);
    k += L * Math.cos(t);
  }
  return s === 0 && k === 0 ? 0 : Math.atan2(s, k) / 4 / RAD;
}

/** Tourne les points de −`deg` autour de l'origine puis place le premier à (0, 0). */
export function tourner(c: Point[], deg: number): Point[] {
  const t = deg * RAD, co = Math.cos(t), si = Math.sin(t);
  const r = c.map(([x, y]): Point => [x * co + y * si, -x * si + y * co]);
  const [x0, y0] = r[0] ?? [0, 0];
  return r.map(([x, y]): Point => [x - x0, y - y0]);
}

export interface MurReleve {
  /** Longueur du mur (mm entiers). */
  longueurMm: number;
  /** Cap du mur (degrés, 0–360, au centième). */
  cap: number;
  /** Vrai = d'équerre avec les points cardinaux (le cap n'est alors qu'une direction E / S / O / N). */
  equerre: boolean;
}

export interface OptionsMurs {
  /** Tourner le contour pour l'aligner sur les points cardinaux (défaut : oui). */
  redresser?: boolean;
  /** Un mur à moins de cet angle d'un point cardinal est dit d'équerre (défaut 0,5°). */
  toleranceEquerreDeg?: number;
  /** Les murs ne sont dits d'équerre que si refermer le contour ainsi ne change aucune longueur de plus que ceci (défaut : TOLERANCE_ECART_MM). */
  retoucheMaxMm?: number;
}

export interface MursDepuisCoins {
  murs: MurReleve[];
  /** Coins retenus (sens horaire, redressés, premier coin à l'origine), mm. */
  coins: Point[];
  /** Rotation appliquée (degrés). */
  rotationDeg: number;
  /** Vrai = l'ordre des coins a été inversé pour suivre le sens horaire. */
  inverse: boolean;
  aireMm2: number;
  perimetreMm: number;
  /** Plus grande retouche de longueur faite pour refermer le contour avec les murs d'équerre (mm). */
  retoucheMm: number;
}

/**
 * Ajuste aux moindres carrés les longueurs `L` (caps fixés) pour que le contour se referme :
 * δ = −Uᵀ (U Uᵀ)⁻¹ e, U = vecteurs unitaires des murs, e = écart de fermeture.
 */
function refermer(L: number[], caps: number[]): number[] | null {
  let ex = 0, ey = 0, a = 0, b = 0, d = 0;
  const u = caps.map((c) => [Math.cos(c * RAD), Math.sin(c * RAD)] as const);
  L.forEach((l, i) => { ex += l * u[i][0]; ey += l * u[i][1]; a += u[i][0] ** 2; b += u[i][0] * u[i][1]; d += u[i][1] ** 2; });
  const det = a * d - b * b;
  if (Math.abs(det) < 1e-9) return null;
  const lx = (d * ex - b * ey) / det, ly = (-b * ex + a * ey) / det;
  return L.map((l, i) => l - (u[i][0] * lx + u[i][1] * ly));
}

/**
 * Contour de coins (mm, repère écran) → murs de la fiche. Moins de 3 coins → null.
 * Un mur presque cardinal devient « d'équerre » seulement si refermer le contour avec ces murs exactement
 * cardinaux ne retouche aucune longueur de plus que `retoucheMaxMm` (sinon les vrais caps sont gardés).
 */
export function mursDepuisCoins(entree: Point[], o: OptionsMurs = {}): MursDepuisCoins | null {
  const brut = entree.filter((p, i) => i === 0 || distance(p, entree[i - 1]) > 0.5);
  if (brut.length > 1 && distance(brut[0], brut[brut.length - 1]) <= 0.5) brut.pop();
  if (brut.length < 3) return null;
  const { coins: horaire, inverse } = enSensHoraire(brut);
  const rotationDeg = o.redresser === false ? 0 : rotationCardinale(horaire);
  const coins = tourner(horaire, rotationDeg);
  const n = coins.length;
  const L = coins.map((a, i) => distance(a, coins[(i + 1) % n]));
  const caps = coins.map((a, i) => capDe(a, coins[(i + 1) % n]));
  const tol = o.toleranceEquerreDeg ?? 0.5;
  const proches = caps.map((c) => Math.abs(ecartAngle(c, Math.round(c / 90) * 90)) <= tol);
  let longueurs = L, capsFinaux = caps, equerre = proches.map(() => false), retoucheMm = 0;
  if (proches.some(Boolean)) {
    const capsCardinaux = caps.map((c, i) => (proches[i] ? norme(Math.round(c / 90) * 90) : c));
    const refermees = refermer(L, capsCardinaux);
    const retouche = refermees ? Math.max(...refermees.map((l, i) => Math.abs(l - L[i]))) : Infinity;
    if (refermees && retouche <= (o.retoucheMaxMm ?? TOLERANCE_ECART_MM) && refermees.every((l) => l > 1)) {
      longueurs = refermees; capsFinaux = capsCardinaux; equerre = proches; retoucheMm = retouche;
    }
  }
  const murs = longueurs.map((l, i): MurReleve => ({ longueurMm: Math.max(1, Math.round(l)), cap: Math.round(norme(capsFinaux[i]) * 100) / 100 % 360, equerre: equerre[i] }));
  return { murs, coins, rotationDeg, inverse, aireMm2: Math.abs(aireSignee(coins)), perimetreMm: L.reduce((s, l) => s + l, 0), retoucheMm };
}

/**
 * Murs relevés → murs de la fiche. Un mur au même rang ET dans la même direction qu'un ancien mur
 * garde sa référence (donc ses photos, ouvertures, nom, note, propriétés) ; les autres sont neufs.
 * `capFixe` : vrai quand l'angle a vraiment été relevé (deux stations, plan coté) : le moteur le respecte.
 */
export function versMursSaisie(
  murs: MurReleve[],
  anciens: MurSaisie[],
  nouvelleRef: () => string,
  o: { capFixe?: boolean; etat?: Exclude<EtatMesure, "NON_MESUREE"> } = {},
): MurSaisie[] {
  const etat = o.etat ?? "CONFIRMEE";
  return murs.map((m, i) => {
    const direction = directionDuCap(m.cap);
    const ancien = anciens[i] && anciens[i].direction === direction ? anciens[i] : null;
    return {
      ...(ancien ?? {}),
      ref: ancien?.ref ?? nouvelleRef(),
      direction,
      longueur: { mm: m.longueurMm, etat },
      nom: ancien?.nom ?? null,
      note: ancien?.note ?? null,
      cap: m.equerre ? null : m.cap,
      capFixe: m.equerre ? false : o.capFixe ?? true,
    };
  });
}

/** Ouverture ou armoire dont le mur a disparu : gardée, détachée, à replacer (comme au croquis). */
export function detacherElement(e: ElementSaisie): ElementSaisie {
  return { ...e, murRef: null, position: NON_MESUREE, coin: null, relation: null, referenceRef: null };
}

/** Remplace les murs de la fiche : éléments des murs disparus détachés, diagonales vers un coin disparu retirées. */
export function remplacerMurs(fiche: FicheSaisie, murs: MurSaisie[]): FicheSaisie {
  const refs = new Set(murs.map((m) => m.ref));
  return {
    ...fiche,
    murs,
    elements: fiche.elements.map((e) => (e.murRef && !refs.has(e.murRef) ? detacherElement(e) : e)),
    controles: (fiche.controles ?? []).filter((c) => refs.has(c.deMurRef) && refs.has(c.aMurRef)),
  };
}

/**
 * Longueurs à DESSINER au croquis (état `dessin` du tableau blanc). Ce sont des unités du dessin : le
 * croquis les relit comme des dixièmes de mm (croquis-biais.ts, coinsLibres : `dessin × 10` = mm).
 */
export function dessinDesMurs(murs: MurSaisie[]): Record<string, number> {
  return Object.fromEntries(murs.map((m) => [m.ref, Math.max(1, Math.round((m.longueur.mm ?? 2000) / 10))]));
}

/** Résout A x = b (Gauss, pivot partiel) ; null si la matrice est (presque) singulière. */
export function resoudre(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((l, i) => [...l, b[i]]);
  const echelle = Math.max(1e-30, ...A.map((l, i) => Math.abs(l[i])));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10 * echelle) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      if (k) for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j];
    x[r] = s / M[r][r];
  }
  return x;
}
