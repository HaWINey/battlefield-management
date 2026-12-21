/**
 * Porte-à-porte, carte : types partagés (plan 18, ticket T1.5, chantier B).
 * Module NEUTRE (ni « use client » ni « use server ») : importable par le serveur (API des portes,
 * regroupement) et par le composant client `components/pap/carte/carte-pap.tsx`.
 */

/** Zone visible de la carte (boîte englobante, degrés WGS84). */
export interface ZoneCarte {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

/** Une épingle (une porte). `donnees` = ce que l'appelant veut retrouver dans `couleur`, `pictogramme` et `onPoint`. */
export interface PointCarte {
  id: string;
  lat: number;
  lng: number;
  donnees: Record<string, unknown>;
}

/** Un groupe d'épingles (regroupement par grille côté serveur, au dézoom). */
export interface GroupeCarte {
  groupe: true;
  lat: number;
  lng: number;
  n: number;
}

export type ElementCarte = PointCarte | GroupeCarte;

export function estGroupe(e: ElementCarte): e is GroupeCarte {
  return (e as GroupeCarte).groupe === true;
}

/** Territoire affiché (polygone GeoJSON en [lng, lat]). */
export interface PolygoneCarte {
  id: string;
  nom: string;
  couleur: string;
  polygone: GeoJSON.Polygon;
}

/** Position d'un membre de l'équipe (pendant un quart). `at` = horodatage ISO ou Date. */
export interface MembreEquipeCarte {
  id: string;
  nom: string;
  lat: number;
  lng: number;
  at: string | Date;
}

export interface MaPositionCarte {
  lat: number;
  lng: number;
  precisionM: number;
}
