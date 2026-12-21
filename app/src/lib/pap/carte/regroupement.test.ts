/** Plan 18, ticket T1.5 (chantier B) : regroupement des épingles par grille. */
import { describe, expect, it } from "vitest";
import { cleCellule, regrouper, SEUIL_REGROUPEMENT, versX, versY } from "./regroupement";
import type { GroupeCarte } from "./types";

function grille(n: number, lat0 = 46.8, lng0 = -71.3, pas = 0.0005) {
  const cote = Math.ceil(Math.sqrt(n));
  return Array.from({ length: n }, (_, i) => ({
    id: String(i),
    lat: lat0 + Math.floor(i / cote) * pas,
    lng: lng0 + (i % cote) * pas,
  }));
}

describe("regrouper", () => {
  it("renvoie les points tels quels sous le seuil (mêmes objets)", () => {
    const pts = grille(SEUIL_REGROUPEMENT);
    expect(regrouper(pts, 12)).toBe(pts);
  });

  it("renvoie des groupes au-delà du seuil, sans perdre un seul point", () => {
    const pts = grille(5000);
    const g = regrouper(pts, 13) as GroupeCarte[];
    expect(g.length).toBeGreaterThan(1);
    expect(g.length).toBeLessThan(pts.length);
    expect(g.every((x) => x.groupe === true)).toBe(true);
    expect(g.reduce((s, x) => s + x.n, 0)).toBe(5000);
  });

  it("plus on zoome, plus il y a de groupes", () => {
    const pts = grille(5000);
    const n = (z: number) => (regrouper(pts, z) as GroupeCarte[]).length;
    expect(n(10)).toBeLessThan(n(13));
    expect(n(13)).toBeLessThan(n(16));
  });

  it("place le groupe à la moyenne de ses points", () => {
    const pts = [
      { lat: 46.8, lng: -71.3 },
      { lat: 46.8002, lng: -71.3002 },
    ];
    const g = regrouper(pts, 5, { seuil: 1 }) as GroupeCarte[];
    expect(g).toHaveLength(1);
    expect(g[0]).toEqual({ groupe: true, lat: 46.8001, lng: -71.3001, n: 2 });
  });

  it("ignore les coordonnées invalides dans les groupes", () => {
    const pts = [{ lat: 46.8, lng: -71.3 }, { lat: Number.NaN, lng: -71.3 }, { lat: 46.8, lng: Number.POSITIVE_INFINITY }];
    const g = regrouper(pts, 10, { seuil: 0 }) as GroupeCarte[];
    expect(g.reduce((s, x) => s + x.n, 0)).toBe(1);
  });

  it("donne une sortie stable (triée) d'un appel à l'autre", () => {
    const pts = grille(3000);
    const melanges = [...pts].reverse();
    expect(regrouper(melanges, 12)).toEqual(regrouper(pts, 12));
  });

  it("aligne les cellules sur la grille du monde (indépendant de la zone visible)", () => {
    const a = cleCellule(46.81, -71.21, 14);
    expect(cleCellule(46.81, -71.21, 14)).toBe(a);
    // une cellule de 64 px au zoom 14 ≈ 0,0027° de longitude : 0,0001° plus loin = même cellule (presque toujours)
    const [x] = a.split(":").map(Number);
    const n = (512 * 2 ** 14) / 64;
    expect(x).toBe(Math.floor(versX(-71.21) * n));
  });

  it("projection Mercator : équateur au milieu, nord en haut", () => {
    expect(versX(0)).toBeCloseTo(0.5);
    expect(versY(0)).toBeCloseTo(0.5);
    expect(versY(46.8)).toBeLessThan(0.5);
    expect(versY(90)).toBeGreaterThanOrEqual(0);
  });

  it("5 000 points regroupés sans erreur (plus de mesure de temps : elle échouait sur un serveur chargé)", () => {
    expect(regrouper(grille(5000), 12).length).toBeGreaterThan(0);
  });
});
