/**
 * Porte-à-porte, carte : regroupement des épingles par grille, côté serveur (plan 18, choix T-E, ticket T1.5, chantier B).
 *
 * Fonction PURE (aucune base, aucun réseau) : l'API des portes (chantier D) lit les adresses de la zone visible
 * puis appelle `regrouper(points, zoom)`. Jusqu'à `seuil` points (2 000 par défaut, contrat B), on renvoie les
 * points tels quels ; au-delà, des groupes (une cellule de grille ≈ `taillePx` pixels à l'écran, au zoom demandé).
 *
 * La grille est calculée en coordonnées Web Mercator normalisées (0..1), donc les cellules ont la même taille
 * à l'écran partout sur la carte. Les cellules sont alignées sur la grille du monde (et non sur la zone
 * visible) : un petit déplacement de la carte ne fait pas « sauter » les groupes.
 */
import type { GroupeCarte } from "./types";

export const SEUIL_REGROUPEMENT = 2000;
export const TAILLE_CELLULE_PX = 64;
/** Taille d'une tuile MapLibre (pixels CSS) : le monde fait 512 × 2^zoom pixels. */
const TAILLE_TUILE = 512;

export interface OptionsRegroupement {
  /** Nombre de points au-delà duquel on renvoie des groupes (défaut 2 000). */
  seuil?: number;
  /** Taille d'une cellule de la grille, en pixels à l'écran (défaut 64). */
  taillePx?: number;
}

/** Longitude → x Web Mercator normalisé (0..1). */
export function versX(lng: number): number {
  return (lng + 180) / 360;
}

/** Latitude → y Web Mercator normalisé (0 au nord, 1 au sud), bornée aux limites de Mercator. */
export function versY(lat: number): number {
  const l = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const s = Math.sin((l * Math.PI) / 180);
  return Math.max(0, Math.min(1, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)));
}

/** Clé de la cellule qui contient (lat, lng) au zoom donné. */
export function cleCellule(lat: number, lng: number, zoom: number, taillePx: number = TAILLE_CELLULE_PX): string {
  const n = (TAILLE_TUILE * 2 ** Math.max(0, zoom)) / taillePx; // cellules par côté du monde
  return `${Math.floor(versX(lng) * n)}:${Math.floor(versY(lat) * n)}`;
}

/**
 * Regroupe les points sur une grille si leur nombre dépasse le seuil.
 * - ≤ seuil : renvoie le tableau d'origine (mêmes objets, même ordre) ;
 * - > seuil : renvoie des `GroupeCarte` (position = moyenne des points de la cellule, `n` = nombre),
 *   triés du plus gros au plus petit puis par position (sortie stable d'un appel à l'autre).
 * Les points sans coordonnées valides sont ignorés dans les groupes.
 */
export function regrouper<T extends { lat: number; lng: number }>(
  points: T[],
  zoom: number,
  opts: OptionsRegroupement = {},
): T[] | GroupeCarte[] {
  const seuil = opts.seuil ?? SEUIL_REGROUPEMENT;
  if (points.length <= seuil) return points;
  const taillePx = opts.taillePx ?? TAILLE_CELLULE_PX;
  const z = Number.isFinite(zoom) ? zoom : 0;

  const cellules = new Map<string, { sLat: number; sLng: number; n: number }>();
  for (const p of points) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    const cle = cleCellule(p.lat, p.lng, z, taillePx);
    const c = cellules.get(cle);
    if (c) {
      c.sLat += p.lat;
      c.sLng += p.lng;
      c.n += 1;
    } else {
      cellules.set(cle, { sLat: p.lat, sLng: p.lng, n: 1 });
    }
  }

  const groupes: GroupeCarte[] = [];
  for (const c of cellules.values()) {
    groupes.push({ groupe: true, lat: arrondir(c.sLat / c.n), lng: arrondir(c.sLng / c.n), n: c.n });
  }
  groupes.sort((a, b) => b.n - a.n || a.lat - b.lat || a.lng - b.lng);
  return groupes;
}

/** 6 décimales ≈ 10 cm : assez pour une épingle, réponse JSON plus légère. */
function arrondir(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}
