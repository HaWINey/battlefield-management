/**
 * Croquis de mesures — ÎLOT EXISTANT posé dans la pièce. Module PUR (client et serveur).
 *
 * L'îlot est un élément ordinaire de la fiche (ElementPiece de type ILOT, « libre ») : x / y = son coin
 * haut-gauche en mm, dans le repère du plan (début du mur 1, x vers l'est, y vers le sud — lib/fiches/geometrie).
 * Sur place, on ne mesure pas x / y : on mesure la DISTANCE de l'îlot à deux murs (un de chaque sens). Ces
 * distances sont converties en x / y ; à la réouverture, elles sont recalculées depuis x / y.
 */
import { calculerPlan } from "./geometrie";
import type { Pt } from "./croquis";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure } from "./types";

/** Dimensions COURANTES proposées (mm), enregistrées comme ESTIMÉES : 72 po × 36 po, caisson de 34 ½ po. */
export const DIMENSIONS_ILOT = { largeur: 1829, profondeur: 914, hauteur: 876 };
export const NOM_ILOT = "Îlot existant";

const estimee = (mm: number): Mesure => ({ mm: Math.round(mm), etat: "ESTIMEE" });

/** Îlot élément libre ? (x et y connus, aucun mur) */
export const estIlotLibre = (e: ElementSaisie) => e.type === "ILOT" && !e.murRef && e.x?.mm != null && e.y?.mm != null;

/** Encombrement au sol (mm) selon la rotation : largeur le long de x à 0°, le long de y à 90°. */
export function encombrement(e: Pick<ElementSaisie, "largeur" | "profondeur" | "rotation">): { lx: number; ly: number } {
  const l = e.largeur.mm ?? DIMENSIONS_ILOT.largeur, p = e.profondeur.mm ?? DIMENSIONS_ILOT.profondeur;
  return e.rotation === 90 || e.rotation === 270 ? { lx: p, ly: l } : { lx: l, ly: p };
}

/** Nouvel îlot CENTRÉ sur le point touché (mm du plan) ; tout est « estimé » tant que rien n'est tapé. */
export function nouvelIlot(ref: string, centre: Pt): ElementSaisie {
  const { largeur, profondeur, hauteur } = DIMENSIONS_ILOT;
  return {
    ref, type: "ILOT", nom: NOM_ILOT, murRef: null,
    position: NON_MESUREE, coin: null, relation: null, referenceRef: null,
    x: estimee(Math.max(0, centre.x - largeur / 2)), y: estimee(Math.max(0, centre.y - profondeur / 2)), rotation: 0,
    largeur: estimee(largeur), profondeur: estimee(profondeur), hauteur: estimee(hauteur), hauteurSol: NON_MESUREE,
    note: null,
  };
}

/**
 * Mur du plan vu comme une droite d'un axe. axe « X » = mur nord-sud (sa droite est x = c) ; « Y » = mur est-ouest
 * (y = c). `de`..`a` = son étendue sur l'autre axe ; `interieur` = côté de la pièce (+1 : x ou y plus grand).
 */
export interface MurAxe { ref: string; index: number; axe: "X" | "Y"; c: number; de: number; a: number; interieur: 1 | -1 }

export function mursAxes(fiche: FicheSaisie): MurAxe[] {
  // Un mur en biais n'est la droite d'aucun axe : on ne s'y réfère pas pour placer l'îlot.
  return calculerPlan(fiche).murs.filter((m) => Math.min(Math.abs(m.sens[0]), Math.abs(m.sens[1])) < 0.02).map((m) => {
    const vertical = Math.abs(m.sens[1]) > Math.abs(m.sens[0]);
    const [i, j] = vertical ? [0, 1] : [1, 0];
    return {
      ref: m.ref, index: m.index, axe: vertical ? "X" : "Y", c: m.debut[i],
      de: Math.min(m.debut[j], m.fin[j]), a: Math.max(m.debut[j], m.fin[j]),
      interieur: (m.normale[i] >= 0 ? 1 : -1) as 1 | -1,
    };
  });
}

/** Distance (mm) du mur au bord de l'îlot qui lui fait face ; négative si l'îlot est derrière le mur. */
export function distanceAuMur(e: ElementSaisie, mur: MurAxe): number {
  const { lx, ly } = encombrement(e);
  const v = mur.axe === "X" ? e.x!.mm! : e.y!.mm!;
  const l = mur.axe === "X" ? lx : ly;
  return mur.interieur === 1 ? v - mur.c : mur.c - (v + l);
}

/** Place l'îlot à `d` mm du mur (bord qui fait face au mur) : nouvelle valeur de x (mur « X ») ou de y. */
export function coordDepuisDistance(e: ElementSaisie, mur: MurAxe, d: number): number {
  const { lx, ly } = encombrement(e);
  const l = mur.axe === "X" ? lx : ly;
  return Math.round(mur.interieur === 1 ? mur.c + d : mur.c - d - l);
}

/**
 * Murs proposés pour les deux cotes : pour chaque axe, parmi ceux qui FONT FACE à l'îlot (îlot du côté intérieur),
 * d'abord ceux dont l'étendue recouvre l'îlot, puis le plus proche. `origine` (réouverture d'un îlot déjà placé) :
 * préfère le mur ouest / nord — la place (x, y = coin haut-gauche) en dépend seule, elle ne bouge donc pas quand
 * on change l'orientation ou les dimensions.
 */
export function mursDeReference(e: ElementSaisie, murs: MurAxe[], origine = false): { X: MurAxe | null; Y: MurAxe | null } {
  const { lx, ly } = encombrement(e);
  const choisir = (axe: "X" | "Y") => {
    const [d0, d1] = axe === "X" ? [e.y!.mm!, e.y!.mm! + ly] : [e.x!.mm!, e.x!.mm! + lx];
    const candidats = murs.filter((m) => m.axe === axe).map((m) => ({ m, d: distanceAuMur(e, m), recouvre: m.de < d1 && m.a > d0 })).filter((c) => c.d >= -1);
    candidats.sort((p, q) => Number(q.recouvre) - Number(p.recouvre) || (origine ? q.m.interieur - p.m.interieur : 0) || p.d - q.d);
    return candidats[0]?.m ?? null;
  };
  return { X: choisir("X"), Y: choisir("Y") };
}

/**
 * Correspondance plan (mm) ↔ dessin, AXE PAR AXE et par morceaux entre les coins : le dessin n'est à l'échelle
 * que lorsque tous les murs sont mesurés ; un îlot posé entre deux murs reste entre ces deux murs à l'écran.
 */
export function correspondance(plan: Pt[], dessin: Pt[]): { versDessin: (p: Pt) => Pt; versPlan: (p: Pt) => Pt } {
  const axe = (k: "x" | "y") => {
    const paires = new Map<number, number[]>();
    plan.forEach((p, i) => { const v = Math.round(p[k]); paires.set(v, [...(paires.get(v) ?? []), dessin[i][k]]); });
    let pts = [...paires.entries()].map(([v, ds]) => [v, ds.reduce((s, x) => s + x, 0) / ds.length] as [number, number]).sort((p, q) => p[0] - q[0]);
    // garde une suite croissante des deux côtés (dessin incohérent → on saute le point)
    pts = pts.filter((p, i, t) => i === 0 || p[1] > t.slice(0, i).reduce((m, q) => Math.max(m, q[1]), -Infinity));
    return pts;
  };
  const interp = (pts: [number, number][], v: number, sens: 0 | 1): number => {
    const [a, b] = sens === 0 ? [0, 1] : [1, 0];
    if (pts.length === 1) return pts[0][b] + (v - pts[0][a]);
    let i = pts.findIndex((p) => p[a] >= v);
    if (i <= 0) i = i === 0 ? 1 : pts.length - 1;
    const p = pts[i - 1], q = pts[i];
    return p[b] + ((v - p[a]) * (q[b] - p[b])) / ((q[a] - p[a]) || 1);
  };
  const X = axe("x"), Y = axe("y");
  return {
    versDessin: (p) => ({ x: interp(X, p.x, 0), y: interp(Y, p.y, 0) }),
    versPlan: (p) => ({ x: interp(X, p.x, 1), y: interp(Y, p.y, 1) }),
  };
}

/** Coins du contour dans le repère du plan (mm), même ordre que les murs. */
export const coinsPlan = (fiche: FicheSaisie): Pt[] => calculerPlan(fiche).murs.map((m) => ({ x: m.debut[0], y: m.debut[1] }));

/** Point dans le contour (pair-impair) ? */
export function dansContour(p: Pt, c: Pt[]): boolean {
  let dedans = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    if ((c[i].y > p.y) !== (c[j].y > p.y) && p.x < ((c[j].x - c[i].x) * (p.y - c[i].y)) / (c[j].y - c[i].y || 1e-9) + c[i].x) dedans = !dedans;
  }
  return dedans;
}
