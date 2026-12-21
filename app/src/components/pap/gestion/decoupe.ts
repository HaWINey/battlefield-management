/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1, chantier F) — découpe automatique d'un territoire : « couper Charlesbourg
 * en 6 secteurs d'environ 400 portes ». Module PUR (testé), utilisé par l'action serveur de la page Territoires.
 *
 * Méthode : bissections ÉQUILIBRÉES récursives (comme un arbre k-d) sur les adresses projetées en mètres. À chaque étape,
 * on coupe le groupe le long de son axe le plus long, au rang qui donne à chaque moitié un nombre de portes proportionnel
 * au nombre de secteurs qu'elle recevra. Résultat : des grappes compactes, de tailles presque égales, déterministes, et
 * séparées par des droites (leurs enveloppes ne se chevauchent pas). Les logements d'un même bâtiment (même clé ou mêmes
 * coordonnées) restent ensemble. Chaque secteur reçoit l'enveloppe convexe de ses portes, élargie d'une petite marge.
 */

export interface PointDecoupe {
  lat: number;
  lng: number;
  /** Bâtiment (idBatiment) : les portes de même clé restent dans le même secteur. */
  cle?: string | null;
}

export interface Secteur {
  /** Indices des points d'entrée. */
  indices: number[];
  /** Nombre de portes. */
  n: number;
  /** Enveloppe convexe élargie, anneau fermé [lng, lat]. */
  polygone: { type: "Polygon"; coordinates: number[][][] };
}

export const SECTEURS_MAX = 50;
export const MARGE_M = 12;

const M_PAR_DEG_LAT = 110_540;
const M_PAR_DEG_LNG_EQ = 111_320;

/** Nombre de secteurs pour viser environ `portesParSecteur` portes chacun (au moins 1, au plus SECTEURS_MAX). */
export function nombreDeSecteurs(total: number, portesParSecteur: number): number {
  if (!(total > 0) || !(portesParSecteur > 0)) return 1;
  return Math.max(1, Math.min(SECTEURS_MAX, Math.round(total / portesParSecteur)));
}

interface Unite { x: number; y: number; indices: number[] }

type XY = [number, number];

/** Enveloppe convexe (chaîne monotone d'Andrew), sens antihoraire, sans répétition du premier point. */
export function enveloppeConvexe(points: XY[]): XY[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]).filter((v, i, t) => i === 0 || v[0] !== t[i - 1][0] || v[1] !== t[i - 1][1]);
  if (p.length < 3) return p;
  const croix = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bas: XY[] = [];
  for (const v of p) {
    while (bas.length >= 2 && croix(bas[bas.length - 2], bas[bas.length - 1], v) <= 0) bas.pop();
    bas.push(v);
  }
  const haut: XY[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const v = p[i];
    while (haut.length >= 2 && croix(haut[haut.length - 2], haut[haut.length - 1], v) <= 0) haut.pop();
    haut.push(v);
  }
  return bas.slice(0, -1).concat(haut.slice(0, -1));
}

/** Enveloppe élargie de `marge` mètres (depuis le centre) ; moins de 3 sommets distincts → rectangle autour. */
function enveloppeElargie(pts: XY[], marge: number): XY[] {
  const h = enveloppeConvexe(pts);
  if (h.length < 3) {
    const xs = pts.map((v) => v[0]);
    const ys = pts.map((v) => v[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs) - marge, Math.max(...xs) + marge, Math.min(...ys) - marge, Math.max(...ys) + marge];
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  }
  const cx = h.reduce((s, v) => s + v[0], 0) / h.length;
  const cy = h.reduce((s, v) => s + v[1], 0) / h.length;
  return h.map(([x, y]) => {
    const d = Math.hypot(x - cx, y - cy) || 1;
    return [x + ((x - cx) / d) * marge, y + ((y - cy) / d) * marge];
  });
}

function bissecter(unites: Unite[], k: number, sortie: Unite[][]): void {
  if (k <= 1 || unites.length <= 1) {
    sortie.push(unites);
    return;
  }
  const xs = unites.map((u) => u.x);
  const ys = unites.map((u) => u.y);
  const axe = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) ? "x" : "y";
  const tries = [...unites].sort((a, b) => a[axe] - b[axe] || (axe === "x" ? a.y - b.y : a.x - b.x));
  const k1 = Math.floor(k / 2);
  const total = tries.reduce((s, u) => s + u.indices.length, 0);
  const cible = (total * k1) / k;
  let cumul = 0;
  let coupe = 0;
  // Plus petit rang dont le cumul atteint la cible ; on garde le rang le plus proche de la cible, chaque moitié non vide.
  while (coupe < tries.length - 1 && cumul + tries[coupe].indices.length <= cible) cumul += tries[coupe++].indices.length;
  if (coupe < tries.length - 1 && Math.abs(cumul + tries[coupe].indices.length - cible) < Math.abs(cumul - cible)) coupe++;
  coupe = Math.max(1, Math.min(tries.length - 1, coupe));
  bissecter(tries.slice(0, coupe), k1, sortie);
  bissecter(tries.slice(coupe), k - k1, sortie);
}

/**
 * Découpe `points` en `n` secteurs (n borné par le nombre de bâtiments distincts et SECTEURS_MAX). Ordre de sortie : de
 * l'ouest vers l'est puis du sud au nord, à peu près (ordre des bissections).
 */
export function decouperEnSecteurs(points: PointDecoupe[], n: number, marge: number = MARGE_M): Secteur[] {
  if (!points.length) return [];
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lng0 = points.reduce((s, p) => s + p.lng, 0) / points.length;
  const mLng = M_PAR_DEG_LNG_EQ * Math.cos((lat0 * Math.PI) / 180);
  const versXY = (p: { lat: number; lng: number }): XY => [(p.lng - lng0) * mLng, (p.lat - lat0) * M_PAR_DEG_LAT];
  const versLngLat = ([x, y]: XY): number[] => [Math.round((lng0 + x / mLng) * 1e7) / 1e7, Math.round((lat0 + y / M_PAR_DEG_LAT) * 1e7) / 1e7];

  // Regroupement par bâtiment (clé), sinon par coordonnées identiques (au 1e-6 °, ≈ 10 cm).
  const parCle = new Map<string, number[]>();
  points.forEach((p, i) => {
    const c = p.cle ? `b:${p.cle}` : `c:${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
    const l = parCle.get(c);
    if (l) l.push(i);
    else parCle.set(c, [i]);
  });
  const unites: Unite[] = [...parCle.values()].map((indices) => {
    const xy = indices.map((i) => versXY(points[i]));
    return { x: xy.reduce((s, v) => s + v[0], 0) / xy.length, y: xy.reduce((s, v) => s + v[1], 0) / xy.length, indices };
  });
  const k = Math.max(1, Math.min(Math.floor(n) || 1, SECTEURS_MAX, unites.length));
  const groupes: Unite[][] = [];
  bissecter(unites, k, groupes);
  return groupes.map((g) => {
    const indices = g.flatMap((u) => u.indices).sort((a, b) => a - b);
    const anneau = enveloppeElargie(indices.map((i) => versXY(points[i])), marge).map(versLngLat);
    anneau.push([...anneau[0]]);
    return { indices, n: indices.length, polygone: { type: "Polygon" as const, coordinates: [anneau] } };
  });
}
