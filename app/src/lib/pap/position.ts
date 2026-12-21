/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.8) — distances et contrôle « à distance » des cognages. Module PUR.
 * Un cognage à plus de 75 m de la porte, ou avec une précision GPS de plus de 100 m, est marqué « à distance »
 * (rapport des cognages inventés, T3.6).
 */

export const SEUIL_DISTANCE_M = 75;
export const SEUIL_PRECISION_M = 100;

const R_TERRE_M = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Distance (m) entre deux points (formule de haversine). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_TERRE_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const coordonneesValides = (lat: unknown, lng: unknown): boolean =>
  typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

export interface ControlePosition {
  /** Distance à la porte (m), null sans position du téléphone. */
  distanceM: number | null;
  /** Marqué « à distance » : trop loin, précision trop faible, ou aucune position. */
  aDistance: boolean;
}

/**
 * Contrôle d'un cognage : sans position du téléphone, le cognage est « à distance » (on ne peut pas prouver la
 * présence) ; sinon distance > 75 m ou précision > 100 m.
 */
export function controlerPosition(
  porte: { lat: number; lng: number },
  tel: { lat?: number | null; lng?: number | null; precisionM?: number | null },
): ControlePosition {
  if (!coordonneesValides(tel.lat, tel.lng)) return { distanceM: null, aDistance: true };
  const d = Math.round(distanceM(porte, { lat: tel.lat as number, lng: tel.lng as number }) * 10) / 10;
  const imprecis = typeof tel.precisionM === "number" && tel.precisionM > SEUIL_PRECISION_M;
  return { distanceM: d, aDistance: d > SEUIL_DISTANCE_M || imprecis };
}

/** Boîte englobante d'un cercle (recherche par zone sans PostGIS). */
export function boiteAutour(lat: number, lng: number, rayonM: number): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const dLat = rayonM / 111_320;
  const dLng = rayonM / (111_320 * Math.max(0.01, Math.cos(rad(lat))));
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
}

/** Polygone GeoJSON ([lng, lat]) — même forme que GeoJSON.Polygon (paquet @types/geojson absent de cette branche). */
export type PolygoneGeo = { type: "Polygon"; coordinates: number[][][] };

/** Point dans un polygone (lancer de rayon, anneau extérieur moins les trous). */
export function pointDansPolygone(lng: number, lat: number, poly: PolygoneGeo): boolean {
  const dans = (anneau: number[][]) => {
    let c = false;
    for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
      const [xi, yi] = anneau[i];
      const [xj, yj] = anneau[j];
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const [ext, ...trous] = poly.coordinates;
  return !!ext && dans(ext) && !trous.some(dans);
}

/** Boîte englobante d'un polygone. */
export function boitePolygone(p: PolygoneGeo): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const pts = p.coordinates[0] ?? [];
  const lngs = pts.map((x) => x[0]);
  const lats = pts.map((x) => x[1]);
  return { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) };
}

/** Polygone valide : anneau fermé d'au moins 4 points (3 sommets), coordonnées valides. */
export function polygoneValide(p: unknown): p is PolygoneGeo {
  const x = p as PolygoneGeo;
  if (!x || x.type !== "Polygon" || !Array.isArray(x.coordinates) || !Array.isArray(x.coordinates[0])) return false;
  const a = x.coordinates[0];
  if (a.length < 4 || a.length > 5000) return false;
  if (!a.every((pt) => Array.isArray(pt) && coordonneesValides(pt[1], pt[0]))) return false;
  const [f, l] = [a[0], a[a.length - 1]];
  return f[0] === l[0] && f[1] === l[1];
}
