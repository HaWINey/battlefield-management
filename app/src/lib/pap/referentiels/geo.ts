/**
 * Plan 18 (porte-à-porte), chantier A, T1.3/T1.5 : calculs géographiques purs (sans PostGIS).
 * - distance haversine en mètres ;
 * - boîte englobante d'un cercle et d'un polygone GeoJSON ;
 * - point dans un polygone (lancer de rayon, trous compris) : remplace @turf/boolean-point-in-polygon tant que
 *   la dépendance n'est pas ajoutée par le chantier B.
 * Coordonnées en degrés (WGS84), GeoJSON = [lng, lat].
 */

export interface Boite {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

/** Polygone GeoJSON minimal (évite de dépendre de @types/geojson). */
export interface PolygoneGeo {
  type: "Polygon";
  coordinates: number[][][];
}

const R_TERRE_M = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Distance en mètres entre deux points (haversine). */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_TERRE_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Boîte qui contient le cercle (lat, lng, rayonM). Légèrement plus grande que le cercle : filtrer ensuite par distanceM. */
export function boiteAutour(lat: number, lng: number, rayonM: number): Boite {
  const dLat = (rayonM / R_TERRE_M) * (180 / Math.PI);
  const cos = Math.max(0.01, Math.cos(rad(lat)));
  const dLng = dLat / cos;
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
}

/** Boîte englobante de l'anneau extérieur d'un polygone. */
export function boitePolygone(p: PolygoneGeo): Boite {
  const ext = p.coordinates[0] ?? [];
  if (!ext.length) throw new Error("Polygone vide");
  let minLat = Infinity, minLng = Infinity, maxLat = -Infinity, maxLng = -Infinity;
  for (const [lng, lat] of ext) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return { minLat, minLng, maxLat, maxLng };
}

/** Point dans un anneau (lancer de rayon). Un point exactement sur un bord peut tomber d'un côté ou de l'autre. */
export function pointDansAnneau(lng: number, lat: number, anneau: number[][]): boolean {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi, yi] = anneau[i];
    const [xj, yj] = anneau[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

/** Point dans un polygone GeoJSON : dans l'anneau extérieur et hors de tous les trous. */
export function pointDansPolygone(lat: number, lng: number, p: PolygoneGeo): boolean {
  const [ext, ...trous] = p.coordinates;
  if (!ext || ext.length < 4) return false;
  if (!pointDansAnneau(lng, lat, ext)) return false;
  return !trous.some((t) => pointDansAnneau(lng, lat, t));
}

/** Boîte valide (bornes finies, min ≤ max, dans les limites du globe). */
export function boiteValide(z: Boite): boolean {
  const v = [z.minLat, z.minLng, z.maxLat, z.maxLng];
  if (!v.every((x) => Number.isFinite(x))) return false;
  if (z.minLat > z.maxLat || z.minLng > z.maxLng) return false;
  return z.minLat >= -90 && z.maxLat <= 90 && z.minLng >= -180 && z.maxLng <= 180;
}

/** Le point le plus proche de (lat, lng) à `rayonM` au plus, ou null. */
export function plusProche<T extends { lat: number; lng: number }>(points: readonly T[], lat: number, lng: number, rayonM: number): T | null {
  let meilleur: T | null = null;
  let dMin = Infinity;
  for (const p of points) {
    const d = distanceM(lat, lng, p.lat, p.lng);
    if (d <= rayonM && d < dMin) { dMin = d; meilleur = p; }
  }
  return meilleur;
}

/** Points à `rayonM` au plus de (lat, lng). */
export function dansRayon<T extends { lat: number; lng: number }>(points: readonly T[], lat: number, lng: number, rayonM: number): T[] {
  return points.filter((p) => distanceM(lat, lng, p.lat, p.lng) <= rayonM);
}
