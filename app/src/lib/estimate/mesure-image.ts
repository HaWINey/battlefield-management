/**
 * T12.9 / R22–R23 — Mesure sur une image : carte satellite (Google Static Maps, échelle connue par la projection
 * Web Mercator) ou plan (échelle donnée par 2 points de distance connue). Module PUR, client et serveur.
 */
export type Pt = [number, number];
export interface Forme { type: "surface" | "longueur"; points: Pt[] }

const RAYON_TERRE = 6378137;
const M_PAR_PI = 0.3048;

/** Mètres par pixel d'une image Static Maps (taille logique ; `scale` 2 double les pixels réels). */
export function metresParPixelCarte(lat: number, zoom: number, scale = 1): number {
  return ((2 * Math.PI * RAYON_TERRE * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom)) / scale;
}

/** Pixel monde Web Mercator (zoom donné) ↔ latitude/longitude. */
function versMonde(lat: number, lng: number, zoom: number): Pt {
  const s = 256 * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * s, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s];
}
function depuisMonde([x, y]: Pt, zoom: number): Pt {
  const s = 256 * 2 ** zoom;
  const lng = (x / s) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / s;
  return [(180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng];
}
/** Point (px depuis le coin haut-gauche d'une image `taille` × `taille` px logiques centrée sur `centre`) → [lat, lng]. */
export function pixelVersLatLng(p: Pt, centre: { lat: number; lng: number }, zoom: number, taille: number): Pt {
  const [cx, cy] = versMonde(centre.lat, centre.lng, zoom);
  return depuisMonde([cx + p[0] - taille / 2, cy + p[1] - taille / 2], zoom);
}
export function latLngVersPixel([lat, lng]: Pt, centre: { lat: number; lng: number }, zoom: number, taille: number): Pt {
  const [cx, cy] = versMonde(centre.lat, centre.lng, zoom);
  const [x, y] = versMonde(lat, lng, zoom);
  return [x - cx + taille / 2, y - cy + taille / 2];
}

/** Échelle d'un plan : distance réelle (pi) entre 2 points cliqués → pieds par pixel. */
export function piedsParPixelPlan(a: Pt, b: Pt, distancePi: number): number | null {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return d > 0 && distancePi > 0 ? distancePi / d : null;
}

/** Surface (lacet) en pi² ou longueur (polyligne) en pi d'une forme, avec l'échelle en pieds par pixel. */
export function mesurerForme(f: Forme, piParPx: number): number {
  const p = f.points;
  if (f.type === "longueur") {
    let l = 0;
    for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    return l * piParPx;
  }
  if (p.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; }
  return (Math.abs(a) / 2) * piParPx * piParPx;
}

export const piedsParPixelCarte = (lat: number, zoom: number, scale = 1) => metresParPixelCarte(lat, zoom, scale) / M_PAR_PI;

/** Total des formes d'un type (surfaces additionnées, longueurs additionnées), arrondi au dixième. */
export function total(formes: Forme[], type: Forme["type"], piParPx: number): number {
  return Math.round(formes.filter((f) => f.type === type).reduce((s, f) => s + mesurerForme(f, piParPx), 0) * 10) / 10;
}

/** Référence gardée dans EstimateLine.sourceRef pour une mesure sur carte ou sur plan. */
export interface RefImage {
  source: "CARTE" | "PLAN";
  /** Paramètres remplis par cette mesure. */
  params: string[];
  /** CARTE : formes en [lat, lng] (GeoJSON-like) ; PLAN : formes en px + échelle. */
  formes: Forme[];
  centre?: { lat: number; lng: number; zoom: number } | null;
  piParPx?: number | null;
}
export function lireRefImage(sourceMesure: string, sourceRef: string | null): RefImage | null {
  if ((sourceMesure !== "CARTE" && sourceMesure !== "PLAN") || !sourceRef) return null;
  try {
    const r = JSON.parse(sourceRef) as RefImage;
    return r && (r.source === "CARTE" || r.source === "PLAN") && Array.isArray(r.params) ? r : null;
  } catch {
    return null;
  }
}
