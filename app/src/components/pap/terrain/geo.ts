/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.1) — appli vendeur /terrain : fonctions PURES de géographie du bandeau
 * (distance, cap, flèche vers la prochaine porte, choix de la prochaine porte non cognée). Testées par geo.test.ts.
 * Module neutre (ni « use client » ni « use server ») : aucun accès au navigateur ni à la base.
 */
import { distanceM } from "@/lib/pap/position";

export { distanceM };

type Pt = { lat: number; lng: number };
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Cap initial (degrés, 0 = nord, 90 = est) pour aller de `a` vers `b`. */
export function capDegres(a: Pt, b: Pt): number {
  const φ1 = rad(a.lat);
  const φ2 = rad(b.lat);
  const Δλ = rad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

const POINTS_CARDINAUX = ["le nord", "le nord-est", "l'est", "le sud-est", "le sud", "le sud-ouest", "l'ouest", "le nord-ouest"];

/** « le nord-est »… (8 directions) */
export function pointCardinal(cap: number): string {
  const i = Math.round((((cap % 360) + 360) % 360) / 45) % 8;
  return POINTS_CARDINAUX[i];
}

/**
 * Rotation de la flèche à l'écran : le cap vers la porte moins la direction où va le vendeur (cap du GPS quand il
 * marche) ; sans direction connue, la flèche est relative au nord (la carte reste orientée nord en haut).
 */
export function rotationFleche(cap: number, directionTelephone: number | null | undefined): number {
  const d = typeof directionTelephone === "number" && Number.isFinite(directionTelephone) ? directionTelephone : 0;
  return (((cap - d) % 360) + 360) % 360;
}

/** « 35 m », « 1,2 km » (arrondi utile à pied). */
export function texteDistance(m: number): string {
  if (!Number.isFinite(m)) return "";
  if (m < 10) return "ici";
  if (m < 1000) return `${Math.round(m / 5) * 5} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

/** Ce que le choix de la prochaine porte lit dans PointCarte.donnees (DonneesPorte, lib/pap/portes.ts). */
export interface PorteCandidate {
  id: string;
  lat: number;
  lng: number;
  donnees: { statutCode?: string | null; bloquee?: boolean; prochaineVisite?: string | null; adresse?: string };
}

/**
 * Prochaine porte à cogner (T2.1) : la plus proche qui n'est ni bloquée ni déjà cognée, OU dont la revisite est due
 * (Revenir du jour, Pas là à recogner). `exclus` : portes que le téléphone vient de cogner (statut pas encore revenu
 * du serveur) et celle qui est ouverte. null si aucune.
 */
export function prochainePorte<T extends PorteCandidate>(points: readonly T[], position: Pt | null, exclus: ReadonlySet<string> = new Set(), maintenant: Date = new Date()): { porte: T; distanceM: number; cap: number } | null {
  if (!position) return null;
  let meilleur: { porte: T; distanceM: number; cap: number } | null = null;
  for (const p of points) {
    if (exclus.has(p.id)) continue;
    const d = p.donnees ?? {};
    if (d.bloquee) continue;
    const revisiteDue = !!d.prochaineVisite && new Date(d.prochaineVisite).getTime() <= maintenant.getTime();
    if (d.statutCode && !revisiteDue) continue;
    const dist = distanceM(position, p);
    if (!meilleur || dist < meilleur.distanceM) meilleur = { porte: p, distanceM: dist, cap: 0 };
  }
  if (meilleur) meilleur.cap = capDegres(position, meilleur.porte);
  return meilleur;
}

/** Boîte englobante d'un ensemble de polygones GeoJSON ([lng, lat]), ou null. */
export function boiteDe(polygones: readonly { coordinates: number[][][] }[]): { minLat: number; minLng: number; maxLat: number; maxLng: number } | null {
  let b: { minLat: number; minLng: number; maxLat: number; maxLng: number } | null = null;
  for (const p of polygones) for (const anneau of p.coordinates) for (const [lng, lat] of anneau) {
    if (!b) b = { minLat: lat, maxLat: lat, minLng: lng, maxLng: lng };
    else { b.minLat = Math.min(b.minLat, lat); b.maxLat = Math.max(b.maxLat, lat); b.minLng = Math.min(b.minLng, lng); b.maxLng = Math.max(b.maxLng, lng); }
  }
  return b;
}

/** Tuiles XYZ (schéma web Mercator) qui couvrent une boîte à un zoom donné. */
export function tuilesDe(b: { minLat: number; minLng: number; maxLat: number; maxLng: number }, z: number): [number, number, number][] {
  const n = 2 ** z;
  const x = (lng: number) => Math.min(n - 1, Math.max(0, Math.floor(((lng + 180) / 360) * n)));
  const y = (lat: number) => {
    const r = rad(Math.max(-85.0511, Math.min(85.0511, lat)));
    return Math.min(n - 1, Math.max(0, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)));
  };
  const out: [number, number, number][] = [];
  for (let tx = x(b.minLng); tx <= x(b.maxLng); tx++) for (let ty = y(b.maxLat); ty <= y(b.minLat); ty++) out.push([z, tx, ty]);
  return out;
}

/** Le point est-il dans la zone visible ? */
export const dansZone = (p: Pt, z: { minLat: number; minLng: number; maxLat: number; maxLng: number }) =>
  p.lat >= z.minLat && p.lat <= z.maxLat && p.lng >= z.minLng && p.lng <= z.maxLng;
