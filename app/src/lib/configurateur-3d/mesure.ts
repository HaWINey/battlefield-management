/**
 * Mesure entre deux points touchés dans la 3D (I2, vue terrain) — module PUR.
 *
 * Les points viennent de la pioche du moteur (coordonnées du plan, en pouces : [x, y, hauteur]). La 3D est une maquette
 * d'intention : la distance est arrondie au quart de pouce et toujours présentée comme approximative (« ≈ »).
 */

export type Point3 = [number, number, number];

/** Distance droite (pouces) entre deux points [x, y, hauteur]. */
export function distance(a: Point3, b: Point3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

const FRACTIONS: Record<number, string> = { 0: "", 1: " ¼", 2: " ½", 3: " ¾" };

/** Pouces → « 3 pi 4 ½ po » (au quart de pouce le plus proche). */
export function piPoFraction(po: number): string {
  const quarts = Math.round(Math.max(0, po) * 4);
  const pi = Math.floor(quarts / 48);
  const reste = quarts - pi * 48;
  const pouces = Math.floor(reste / 4);
  const frac = FRACTIONS[reste % 4];
  // « 4 ½ po », « ½ po » (sans « 0 »), rien si 0
  const texteP = pouces ? `${pouces}${frac} po` : frac ? `${frac.trim()} po` : "";
  if (!pi) return texteP || "0 po";
  return texteP ? `${pi} pi ${texteP}` : `${pi} pi`;
}

export interface Mesure {
  /** Distance droite (pouces). */
  distance: number;
  /** Écart horizontal (au sol) et vertical (pouces). */
  horizontal: number;
  vertical: number;
  texte: string;
  detail: string | null;
}

/** Mesure lisible entre deux points : « ≈ 3 pi 4 ½ po » (+ horizontal / vertical si les deux comptent). */
export function mesurer(a: Point3, b: Point3): Mesure {
  const d = distance(a, b);
  const h = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const v = Math.abs(b[2] - a[2]);
  const detail = h >= 1 && v >= 1 ? `horizontal ${piPoFraction(h)}, vertical ${piPoFraction(v)}` : null;
  return { distance: d, horizontal: h, vertical: v, texte: `≈ ${piPoFraction(d)}`, detail };
}
