/**
 * Murs en biais et diagonales au croquis — module PUR. Plan mesures-reekon, lot B.
 *
 * « Couper un coin » remplace un coin par un mur en biais (pan coupé, baie en angle). Le cap du nouveau
 * mur n'est qu'un point de départ : son vrai angle est calculé par le moteur à partir des longueurs.
 */

import { aireEtPerimetre, calculerForme, capDuMur, directionDuCap, estEnBiais } from "./forme";
import { NON_MESUREE, type ControleSaisie, type FicheSaisie, type MurSaisie } from "./types";
import type { Pt } from "./croquis";

const norme = (deg: number) => ((deg % 360) + 360) % 360;

/** Cap à mi-chemin entre deux caps (par le plus court). */
export function capMoyen(a: number, b: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return norme(a + d / 2);
}

/**
 * Coupe le coin `i` (entre le mur i − 1 et le mur i) par un mur en biais. Les deux murs voisins
 * raccourcissent : leur mesure, prise jusqu'au coin, ne vaut plus → remise « à mesurer ».
 * null si la pièce a moins de 3 murs ou si un voisin est déjà en biais à ce coin.
 */
export function couperCoin(fiche: FicheSaisie, dessin: Record<string, number>, i: number, nouvelleRef: () => string): { fiche: FicheSaisie; dessin: Record<string, number>; ref: string } | null {
  const n = fiche.murs.length;
  if (n < 3 || i < 0 || i >= n) return null;
  const avant = fiche.murs[(i - 1 + n) % n], apres = fiche.murs[i];
  if (estEnBiais(avant) || estEnBiais(apres)) return null;
  const lA = dessin[avant.ref] ?? 200, lB = dessin[apres.ref] ?? 200;
  const coupe = Math.max(8, Math.min(lA, lB) * 0.3);
  const cap = Math.round(capMoyen(capDuMur(avant), capDuMur(apres)));
  const ref = nouvelleRef();
  const biais: MurSaisie = { ref, direction: directionDuCap(cap), cap, capFixe: false, longueur: NON_MESUREE, nom: null, note: null };
  const murs = fiche.murs.flatMap((m, k) => {
    const raccourci = m.ref === avant.ref || m.ref === apres.ref ? { ...m, longueur: NON_MESUREE } : m;
    return k === i ? [biais, raccourci] : [raccourci];
  });
  return {
    fiche: { ...fiche, murs, controles: fiche.controles ?? [] },
    dessin: { ...dessin, [avant.ref]: lA - coupe, [apres.ref]: lB - coupe, [ref]: Math.round(Math.hypot(coupe, coupe)) },
    ref,
  };
}

/** Retire un mur en biais : ses deux voisins se rejoignent de nouveau en un coin (leurs mesures sont à reprendre). */
export function retirerBiais(fiche: FicheSaisie, dessin: Record<string, number>, ref: string): { fiche: FicheSaisie; dessin: Record<string, number> } | null {
  const n = fiche.murs.length;
  const i = fiche.murs.findIndex((m) => m.ref === ref);
  if (i < 0 || n < 4 || !estEnBiais(fiche.murs[i])) return null;
  const avant = fiche.murs[(i - 1 + n) % n], apres = fiche.murs[(i + 1) % n];
  const coupe = (dessin[ref] ?? 0) / Math.SQRT2;
  const murs = fiche.murs.filter((m) => m.ref !== ref).map((m) => (m.ref === avant.ref || m.ref === apres.ref ? { ...m, longueur: NON_MESUREE } : m));
  const reste = { ...dessin, [avant.ref]: (dessin[avant.ref] ?? 200) + coupe, [apres.ref]: (dessin[apres.ref] ?? 200) + coupe };
  delete reste[ref];
  return {
    fiche: { ...fiche, murs, elements: fiche.elements.map((e) => (e.murRef === ref ? { ...e, murRef: null } : e)), controles: (fiche.controles ?? []).filter((c) => c.deMurRef !== ref && c.aMurRef !== ref) },
    dessin: reste,
  };
}

/**
 * Coins à dessiner d'une pièce de forme libre (contour FERMÉ : le dernier point revient au premier).
 * Toutes les longueurs mesurées → vraies proportions (avec les diagonales) ; sinon, les longueurs du dessin.
 */
export function coinsLibres(fiche: FicheSaisie, dessin: Record<string, number>, toutesMesurees: boolean): Pt[] | null {
  const source: Pick<FicheSaisie, "murs" | "controles"> = toutesMesurees
    ? fiche
    : { murs: fiche.murs.map((m) => ({ ...m, longueur: { mm: Math.max(1, Math.round((dessin[m.ref] ?? 200) * 10)), etat: "ESTIMEE" as const } })), controles: [] };
  const forme = calculerForme(source);
  if (!forme) return null;
  const pts = forme.moteur.coins.map(([x, y]) => ({ x, y }));
  return [...pts, pts[0]];
}

/** Nouvelle diagonale entre deux coins, ou null si elle existe déjà ou relie deux coins voisins. */
export function nouvelleDiagonale(fiche: FicheSaisie, de: number, a: number, ref: string): ControleSaisie | null {
  const n = fiche.murs.length;
  if (de === a || de < 0 || a < 0 || de >= n || a >= n) return null;
  if (Math.abs(de - a) === 1 || Math.abs(de - a) === n - 1) return null;
  const [r1, r2] = [fiche.murs[de].ref, fiche.murs[a].ref];
  if ((fiche.controles ?? []).some((c) => (c.deMurRef === r1 && c.aMurRef === r2) || (c.deMurRef === r2 && c.aMurRef === r1))) return null;
  return { ref, deMurRef: r1, aMurRef: r2, longueur: NON_MESUREE, note: null };
}

/** Surface et périmètre d'une pièce de forme libre, seulement si tout est mesuré et que les mesures concordent. */
export function mesuresLibres(fiche: FicheSaisie, toleranceMm: number): { aireMm2: number; perimetreMm: number } | null {
  if (fiche.murs.some((m) => m.longueur.mm === null)) return null;
  const forme = calculerForme(fiche);
  if (!forme || forme.moteur.pireEcart > toleranceMm) return null;
  return { aireMm2: aireEtPerimetre(forme.moteur.coins).aireMm2, perimetreMm: fiche.murs.reduce((s, m) => s + m.longueur.mm!, 0) };
}
