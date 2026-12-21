/**
 * Porte-à-porte, carte : géométrie utilitaire (plan 18, tickets T1.5 et T3.1, chantier B).
 * Fonctions PURES : cercle de précision GPS, polygone fermé et orienté (RFC 7946), simplification d'un tracé
 * à main levée, initiales d'un membre de l'équipe, aire d'un territoire.
 */
import turfArea from "@turf/area";
import { lineString, polygon as turfPolygon } from "@turf/helpers";
import turfSimplify from "@turf/simplify";

export type Position = [number, number]; // [lng, lat]

const RAYON_TERRE_M = 6_371_008.8;

/** Cercle (polygone de `n` côtés) de rayon `rayonM` autour de (lat, lng) : précision GPS de « ma position ». */
export function cerclePrecision(lat: number, lng: number, rayonM: number, n: number = 48): GeoJSON.Polygon {
  const r = Math.max(0, rayonM) / RAYON_TERRE_M;
  const la = (lat * Math.PI) / 180;
  const lo = (lng * Math.PI) / 180;
  const anneau: Position[] = [];
  for (let i = 0; i < n; i++) {
    const b = (2 * Math.PI * i) / n;
    const la2 = Math.asin(Math.sin(la) * Math.cos(r) + Math.cos(la) * Math.sin(r) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(r) * Math.cos(la), Math.cos(r) - Math.sin(la) * Math.sin(la2));
    anneau.push([(lo2 * 180) / Math.PI, (la2 * 180) / Math.PI]);
  }
  anneau.push(anneau[0]);
  return { type: "Polygon", coordinates: [anneau] };
}

/** Aire signée d'un anneau (planaire, en degrés²) : > 0 = sens antihoraire. */
function aireSignee(anneau: Position[]): number {
  let s = 0;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    s += (anneau[j][0] - anneau[i][0]) * (anneau[j][1] + anneau[i][1]);
  }
  return s / 2;
}

/**
 * Polygone GeoJSON à partir des sommets posés (sans répétition du premier) : anneau fermé, sommets consécutifs
 * identiques retirés, orienté dans le sens antihoraire (règle de la main droite, RFC 7946). Moins de 3 sommets → null.
 */
export function fermerPolygone(sommets: Position[]): GeoJSON.Polygon | null {
  const propres: Position[] = [];
  for (const p of sommets) {
    const d = propres[propres.length - 1];
    if (!d || d[0] !== p[0] || d[1] !== p[1]) propres.push([p[0], p[1]]);
  }
  while (propres.length > 1 && propres[0][0] === propres[propres.length - 1][0] && propres[0][1] === propres[propres.length - 1][1]) {
    propres.pop();
  }
  if (propres.length < 3) return null;
  const oriente = aireSignee(propres) < 0 ? [propres[0], ...propres.slice(1).reverse()] : propres; // garde le 1er sommet
  return { type: "Polygon", coordinates: [[...oriente, oriente[0]]] };
}

/** Sommets (sans le point de fermeture) d'un polygone existant : pour modifier un territoire. */
export function sommetsDe(poly: GeoJSON.Polygon | null | undefined): Position[] {
  const anneau = poly?.coordinates?.[0] ?? [];
  const s = anneau.map((p) => [p[0], p[1]] as Position);
  if (s.length > 1 && s[0][0] === s[s.length - 1][0] && s[0][1] === s[s.length - 1][1]) s.pop();
  return s;
}

/**
 * Simplifie un tracé à main levée (Douglas-Peucker). `toleranceDeg` en degrés : la carte passe l'équivalent
 * de 3 à 4 pixels au zoom courant. Garde toujours le premier et le dernier point.
 */
export function simplifierTrace(trace: Position[], toleranceDeg: number): Position[] {
  if (trace.length <= 2) return trace.map((p) => [p[0], p[1]] as Position);
  const s = turfSimplify(lineString(trace), { tolerance: Math.max(0, toleranceDeg), highQuality: false, mutate: false });
  return s.geometry.coordinates.map((p) => [p[0], p[1]] as Position);
}

/** Degrés de longitude par pixel au zoom donné (tuiles de 512 px) : pour convertir une tolérance en pixels. */
export function degresParPixel(zoom: number): number {
  return 360 / (512 * 2 ** zoom);
}

/** Aire d'un polygone en m² (turf, sphérique). */
export function aireM2(poly: GeoJSON.Polygon): number {
  return turfArea(turfPolygon(poly.coordinates));
}

/** Initiales (2 lettres au plus) : « Jo Tremblay » → « JT », « Jo » → « JO ». */
export function initiales(nom: string): string {
  const mots = nom.trim().split(/[\s\-_.]+/).filter(Boolean);
  if (mots.length === 0) return "?";
  if (mots.length === 1) return mots[0].slice(0, 2).toLocaleUpperCase("fr-CA");
  return (mots[0][0] + mots[mots.length - 1][0]).toLocaleUpperCase("fr-CA");
}

/**
 * Point où écrire le nom d'un territoire : centre de gravité de l'anneau extérieur ; s'il tombe dehors (forme en U),
 * milieu du plus large segment intérieur sur l'horizontale qui passe par ce centre. Une seule étiquette par
 * territoire (une étiquette posée sur le polygone se répète dans chaque tuile).
 */
export function pointEtiquette(poly: GeoJSON.Polygon): Position | null {
  const anneau = (poly.coordinates[0] ?? []) as Position[];
  if (anneau.length < 4) return null;
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const f = anneau[j][0] * anneau[i][1] - anneau[i][0] * anneau[j][1];
    a += f;
    cx += (anneau[j][0] + anneau[i][0]) * f;
    cy += (anneau[j][1] + anneau[i][1]) * f;
  }
  if (a === 0) return anneau[0];
  const c: Position = [cx / (3 * a), cy / (3 * a)];
  if (dansAnneau(c, anneau)) return c;
  const xs: number[] = [];
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [x1, y1] = anneau[j];
    const [x2, y2] = anneau[i];
    if ((y1 > c[1]) !== (y2 > c[1])) xs.push(x1 + ((c[1] - y1) * (x2 - x1)) / (y2 - y1));
  }
  xs.sort((p, q) => p - q);
  let meilleur: Position | null = null;
  let largeur = -1;
  for (let k = 0; k + 1 < xs.length; k += 2) {
    if (xs[k + 1] - xs[k] > largeur) {
      largeur = xs[k + 1] - xs[k];
      meilleur = [(xs[k] + xs[k + 1]) / 2, c[1]];
    }
  }
  return meilleur ?? anneau[0];
}

/** Point dans un anneau (lancer de rayon). */
export function dansAnneau(p: Position, anneau: Position[]): boolean {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi, yi] = anneau[i];
    const [xj, yj] = anneau[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
