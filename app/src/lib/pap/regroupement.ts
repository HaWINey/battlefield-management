/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, choix T-E) — regroupement SIMPLE des épingles sur une grille côté serveur.
 * ⚠ Version provisoire du chantier D : le chantier B livre `lib/pap/carte/regroupement.ts` (`regrouper(points, zoom)`) ;
 * à l'intégration, /api/pap/portes doit appeler celle-là (même entrée, même sortie). Module PUR.
 */

export interface PointCarte { id: string; lat: number; lng: number; donnees: Record<string, unknown> }
export interface GroupeCarte { groupe: true; lat: number; lng: number; n: number }

/** Au-delà de ce nombre de points, on renvoie des groupes (taille de cellule selon le zoom). */
export const MAX_POINTS = 2000;

/** Taille de cellule (degrés) : ~ 60 px à ce zoom (tuiles de 256 px). */
export function cellule(zoom: number): number {
  return (360 / 2 ** Math.max(0, Math.min(22, zoom))) * (60 / 256);
}

/** Groupes (barycentre, effectif) sur une grille dépendant du zoom. */
export function regrouperSimple(points: { lat: number; lng: number }[], zoom: number): GroupeCarte[] {
  const c = cellule(zoom);
  const cases = new Map<string, { lat: number; lng: number; n: number }>();
  for (const p of points) {
    const k = `${Math.floor(p.lat / c)}:${Math.floor(p.lng / c)}`;
    const g = cases.get(k) ?? { lat: 0, lng: 0, n: 0 };
    g.lat += p.lat;
    g.lng += p.lng;
    g.n++;
    cases.set(k, g);
  }
  return [...cases.values()].map((g) => ({ groupe: true as const, lat: g.lat / g.n, lng: g.lng / g.n, n: g.n }));
}

/** Points tels quels, ou groupes s'ils sont trop nombreux. */
export function pointsOuGroupes(points: PointCarte[], zoom: number): { regroupe: false; points: PointCarte[] } | { regroupe: true; points: GroupeCarte[] } {
  if (points.length > MAX_POINTS) return { regroupe: true, points: regrouperSimple(points, zoom) };
  return { regroupe: false, points };
}
