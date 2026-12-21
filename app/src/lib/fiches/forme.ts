/**
 * Forme d'une pièce, d'équerre ou non — PUR. Plan mesures-reekon, § 1.3.
 *
 * Une fiche « d'équerre » (tous les murs E / S / O / N, aucune diagonale) se calcule comme avant, par
 * simple addition. Dès qu'un mur est en biais ou qu'une diagonale est entrée, la pièce passe par le
 * moteur (lib/fiches/moteur.ts), qui place les coins au mieux de TOUTES les mesures.
 */

import { calculerPiece, type ControleMoteur, type MurMoteur, type ResultatMoteur } from "./moteur";
import type { DirectionMur, FicheSaisie, MurSaisie } from "./types";

export const CAP_DIRECTION: Record<DirectionMur, number> = { E: 0, S: 90, O: 180, N: 270 };

const norme = (deg: number) => ((deg % 360) + 360) % 360;

/** Point cardinal le plus proche d'un cap. */
export function directionDuCap(cap: number): DirectionMur {
  const c = norme(cap);
  return c < 45 || c >= 315 ? "E" : c < 135 ? "S" : c < 225 ? "O" : "N";
}

/** Vrai = ce mur n'est pas d'équerre avec les points cardinaux de la pièce. */
export function estEnBiais(m: Pick<MurSaisie, "cap">): boolean {
  return m.cap != null && Math.abs(norme(m.cap) - Math.round(norme(m.cap) / 90) * 90) > 0.01;
}

/** Cap supposé d'un mur (degrés). */
export function capDuMur(m: Pick<MurSaisie, "cap" | "direction">): number {
  return m.cap != null ? norme(m.cap) : CAP_DIRECTION[m.direction];
}

/** Vrai = la fiche a un mur en biais, un angle relevé ou une diagonale : elle se calcule par le moteur. */
export function estFormeLibre(fiche: Pick<FicheSaisie, "murs" | "controles">): boolean {
  return fiche.murs.some((m) => estEnBiais(m) || m.capFixe) || (fiche.controles ?? []).some((c) => c.longueur.mm !== null);
}

export interface FormeCalculee {
  moteur: ResultatMoteur;
  /** Indices des diagonales de la fiche réellement prises en compte (mêmes rangs que `fiche.controles`). */
  controles: ControleMoteur[];
}

/**
 * Calcule la pièce par le moteur. `dessin` = longueur à utiliser pour amorcer un mur non mesuré.
 * null si la pièce a moins de 3 murs.
 */
export function calculerForme(fiche: Pick<FicheSaisie, "murs" | "controles">, dessin?: (index: number) => number | undefined): FormeCalculee | null {
  const rang = new Map(fiche.murs.map((m, i) => [m.ref, i]));
  const murs: MurMoteur[] = fiche.murs.map((m, i) => ({
    mm: m.longueur.mm,
    estimee: m.longueur.etat === "ESTIMEE",
    cap: capDuMur(m),
    capConnu: m.capFixe ? "mesure" : estEnBiais(m) ? "libre" : "equerre",
    dessinMm: dessin?.(i),
  }));
  // Les diagonales gardent leur rang (une diagonale sans mesure ou sans coin vaut « absente »).
  const controles: ControleMoteur[] = (fiche.controles ?? []).map((c) => ({
    de: rang.get(c.deMurRef) ?? -1,
    a: rang.get(c.aMurRef) ?? -1,
    mm: c.longueur.mm ?? 0,
    estimee: c.longueur.etat === "ESTIMEE",
  }));
  const moteur = calculerPiece(murs, controles);
  return moteur && { moteur, controles };
}

/** Aire (mm²) et périmètre (mm) d'un contour fermé de coins. */
export function aireEtPerimetre(coins: [number, number][]): { aireMm2: number; perimetreMm: number } {
  let aire = 0, perimetre = 0;
  for (let i = 0; i < coins.length; i++) {
    const a = coins[i], b = coins[(i + 1) % coins.length];
    aire += a[0] * b[1] - b[0] * a[1];
    perimetre += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return { aireMm2: Math.abs(aire / 2), perimetreMm: perimetre };
}

/** Deux segments se croisent-ils franchement (hors bouts partagés) ? */
export function segmentsSeCroisent(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const o = (p: [number, number], q: [number, number], r: [number, number]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  const eps = 1e-6;
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

/**
 * Mur courbe : arc de cercle de corde `corde` et de flèche `fleche` (mm, valeur absolue).
 * Renvoie la longueur de l'arc et l'aire du segment (entre la corde et l'arc). Mur droit → la corde, 0.
 */
export function arcDeMur(corde: number, fleche: number): { longueurMm: number; aireMm2: number; rayonMm: number | null } {
  const s = Math.min(Math.abs(fleche), corde / 2);
  if (corde <= 0 || s < 1) return { longueurMm: corde, aireMm2: 0, rayonMm: null };
  const R = (corde * corde) / (8 * s) + s / 2;
  const demiAngle = Math.asin(Math.min(1, corde / (2 * R)));
  return { longueurMm: 2 * R * demiAngle, aireMm2: R * R * demiAngle - (corde / 2) * (R - s), rayonMm: R };
}

/**
 * Ce que les murs courbes ajoutent à une pièce calculée en murs droits : aire (positive si bombé vers
 * l'extérieur) et longueur en plus de chaque mur (arc − corde).
 */
export function correctionCourbes(murs: Pick<MurSaisie, "longueur" | "flecheMm">[]): { aireMm2: number; longueurEnPlus: number[] } {
  let aireMm2 = 0;
  const longueurEnPlus = murs.map((m) => {
    if (!m.flecheMm || m.longueur.mm === null) return 0;
    const a = arcDeMur(m.longueur.mm, m.flecheMm);
    aireMm2 += Math.sign(m.flecheMm) * a.aireMm2;
    return a.longueurMm - m.longueur.mm;
  });
  return { aireMm2, longueurEnPlus };
}
