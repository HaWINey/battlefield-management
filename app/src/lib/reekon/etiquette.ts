/**
 * Format d'impression de l'imprimante d'étiquettes REEKON P1L — module PUR.
 * SDK REEKON rév. 1.5, section II, figures 22 et 23.
 *
 * Une étiquette = 3 écritures sur la caractéristique Print (0xAE01) :
 *   1. entête 1 : 3a 5a 00 00 00 00 00 0a (toujours le même) ;
 *   2. entête 2 : 3a 30, hauteur (uint16), longueur (uint16), 00 05 ;
 *   3. données : les rangées en « row runs » (figure 23), envoyées en morceaux de la taille de la MTU.
 * Tête d'impression : 384 points (48 octets) de large, 8 points par mm. Bit 7 = point le plus à gauche, 1 = noir.
 */

export const POINTS_TETE = 384;
export const OCTETS_TETE = POINTS_TETE / 8;
export const RANGEES_BLANCHES_AJOUTEES = 5;
export const ENTETE_1: readonly number[] = [0x3a, 0x5a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0a];

export type Point = 0 | 1;
export type ImageEtiquette = readonly (readonly Point[])[];

export type FormatEtiquette = "30x50" | "50x80";
/** Le côté de 50 mm passe sous la tête : 30 × 50 mm = 384 × 240 points, 50 × 80 mm = 384 × 624 points. */
export const FORMATS_ETIQUETTE: Record<FormatEtiquette, { largeur: number; hauteur: number; libelle: string; attenteMs: number }> = {
  "30x50": { largeur: POINTS_TETE, hauteur: 240, libelle: "30 × 50 mm", attenteMs: 1500 },
  "50x80": { largeur: POINTS_TETE, hauteur: 624, libelle: "50 × 80 mm", attenteMs: 2500 },
};

/** Rangée de points → 48 octets (coupée à 384 points ; plus courte = imprimée depuis la gauche, le reste blanc). */
export function rangeeEnOctets(rangee: readonly Point[]): Uint8Array {
  const o = new Uint8Array(OCTETS_TETE);
  const n = Math.min(rangee.length, POINTS_TETE);
  for (let x = 0; x < n; x++) if (rangee[x] === 1) o[x >> 3] |= 0x80 >> (x & 7);
  return o;
}

/** Une « row run » (figure 23) : 3c, nombre (uint16), marge gauche, marge droite (octets blancs non envoyés), données. */
export function serieRangee(octets: Uint8Array, nombre: number): number[] {
  if (!Number.isInteger(nombre) || nombre < 1 || nombre > 0xffff) throw new Error("Nombre de rangées hors bornes (1 à 65 535).");
  let gauche = 0;
  while (gauche < OCTETS_TETE && octets[gauche] === 0) gauche++;
  if (gauche === OCTETS_TETE) return [0x3c, nombre & 0xff, nombre >> 8, OCTETS_TETE, 0x00]; // rangée blanche : 5 octets
  let droite = 0;
  while (octets[OCTETS_TETE - 1 - droite] === 0) droite++;
  return [0x3c, nombre & 0xff, nombre >> 8, gauche, droite, ...octets.subarray(gauche, OCTETS_TETE - droite)];
}

const egales = (a: Uint8Array, b: Uint8Array) => a.every((v, i) => v === b[i]);

export interface TravailImpression {
  entete1: Uint8Array;
  entete2: Uint8Array;
  donnees: Uint8Array;
  /** Rangées imprimées, les 5 blanches comprises. */
  hauteur: number;
}

/** Image 1 bit → les 3 écritures d'une étiquette. Les rangées identiques qui se suivent sont fusionnées. */
export function travailImpression(image: ImageEtiquette): TravailImpression {
  const rangees = image.map(rangeeEnOctets);
  for (let i = 0; i < RANGEES_BLANCHES_AJOUTEES; i++) rangees.push(new Uint8Array(OCTETS_TETE));
  const hauteur = rangees.length;
  if (hauteur > 0xffff) throw new Error("Image trop haute pour l'imprimante.");
  const donnees: number[] = [];
  for (let y = 0; y < rangees.length; ) {
    let n = 1;
    while (y + n < rangees.length && n < 0xffff && egales(rangees[y + n], rangees[y])) n++;
    donnees.push(...serieRangee(rangees[y], n));
    y += n;
  }
  const longueur = donnees.length;
  if (longueur > 0xffff) throw new Error("Étiquette trop chargée pour l'imprimante (plus de 65 535 octets).");
  return {
    entete1: Uint8Array.from(ENTETE_1),
    entete2: Uint8Array.from([0x3a, OCTETS_TETE, hauteur & 0xff, hauteur >> 8, longueur & 0xff, longueur >> 8, 0x00, 0x05]),
    donnees: Uint8Array.from(donnees),
    hauteur,
  };
}

/** Coupe en morceaux de `taille` octets au plus (dernier morceau plus court). */
export function decouper(donnees: Uint8Array, taille: number): Uint8Array[] {
  if (!Number.isInteger(taille) || taille < 1) throw new Error("Taille de morceau invalide.");
  const out: Uint8Array[] = [];
  for (let i = 0; i < donnees.length; i += taille) out.push(donnees.subarray(i, i + taille));
  return out;
}

/** Image vide (tout blanc) aux dimensions d'un format. */
export const imageBlanche = (largeur: number, hauteur: number): Point[][] =>
  Array.from({ length: hauteur }, () => new Array<Point>(largeur).fill(0));
