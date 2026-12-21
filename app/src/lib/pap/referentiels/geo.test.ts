// Plan 18 (porte-à-porte), chantier A : tests des calculs géographiques purs.
import { describe, expect, it } from "vitest";
import { boiteAutour, boitePolygone, boiteValide, dansRayon, distanceM, plusProche, pointDansPolygone, type PolygoneGeo } from "./geo";

const carre: PolygoneGeo = { type: "Polygon", coordinates: [[[-71.3, 46.8], [-71.2, 46.8], [-71.2, 46.9], [-71.3, 46.9], [-71.3, 46.8]]] };
const avecTrou: PolygoneGeo = {
  type: "Polygon",
  coordinates: [carre.coordinates[0], [[-71.26, 46.84], [-71.24, 46.84], [-71.24, 46.86], [-71.26, 46.86], [-71.26, 46.84]]],
};
// En « L » (concave) : le coin nord-est est dehors.
const enL: PolygoneGeo = { type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0]]] };

describe("distanceM", () => {
  it("vaut 0 au même point et ~111 km par degré de latitude", () => {
    expect(distanceM(46.8, -71.2, 46.8, -71.2)).toBe(0);
    expect(distanceM(46, -71, 47, -71)).toBeGreaterThan(111_000);
    expect(distanceM(46, -71, 47, -71)).toBeLessThan(111_400);
  });
  it("Château Frontenac → Assemblée nationale ≈ 1,1 km", () => {
    const d = distanceM(46.8119, -71.2047, 46.8087, -71.2142);
    expect(d).toBeGreaterThan(700);
    expect(d).toBeLessThan(1000);
  });
});

describe("boiteAutour", () => {
  it("contient le cercle", () => {
    const b = boiteAutour(46.8, -71.2, 100);
    expect(distanceM(46.8, -71.2, b.maxLat, -71.2)).toBeCloseTo(100, 0);
    expect(distanceM(46.8, -71.2, 46.8, b.maxLng)).toBeGreaterThanOrEqual(99.9);
    expect(b.minLat).toBeLessThan(46.8);
  });
});

describe("pointDansPolygone", () => {
  it("dedans et dehors d'un carré", () => {
    expect(pointDansPolygone(46.85, -71.25, carre)).toBe(true);
    expect(pointDansPolygone(46.95, -71.25, carre)).toBe(false);
    expect(pointDansPolygone(46.85, -71.35, carre)).toBe(false);
  });
  it("respecte les trous", () => {
    expect(pointDansPolygone(46.85, -71.25, avecTrou)).toBe(false);
    expect(pointDansPolygone(46.82, -71.28, avecTrou)).toBe(true);
  });
  it("polygone concave", () => {
    expect(pointDansPolygone(0.5, 0.5, enL)).toBe(true);
    expect(pointDansPolygone(1.5, 0.5, enL)).toBe(true); // lat 1.5, lng 0.5 : branche verticale
    expect(pointDansPolygone(1.5, 1.5, enL)).toBe(false);
  });
  it("polygone dégénéré → false", () => {
    expect(pointDansPolygone(0, 0, { type: "Polygon", coordinates: [[[0, 0], [1, 1]]] })).toBe(false);
    expect(pointDansPolygone(0, 0, { type: "Polygon", coordinates: [] })).toBe(false);
  });
});

describe("boites", () => {
  it("boitePolygone et boiteValide", () => {
    expect(boitePolygone(carre)).toEqual({ minLat: 46.8, minLng: -71.3, maxLat: 46.9, maxLng: -71.2 });
    expect(boiteValide({ minLat: 46.8, minLng: -71.3, maxLat: 46.9, maxLng: -71.2 })).toBe(true);
    expect(boiteValide({ minLat: 47, minLng: -71.3, maxLat: 46.9, maxLng: -71.2 })).toBe(false);
    expect(boiteValide({ minLat: NaN, minLng: -71.3, maxLat: 46.9, maxLng: -71.2 })).toBe(false);
    expect(() => boitePolygone({ type: "Polygon", coordinates: [] })).toThrow();
  });
});

describe("plusProche / dansRayon", () => {
  const pts = [{ id: "a", lat: 46.8, lng: -71.2 }, { id: "b", lat: 46.8001, lng: -71.2 }, { id: "c", lat: 46.81, lng: -71.2 }];
  it("choisit le plus proche dans le rayon", () => {
    expect(plusProche(pts, 46.80008, -71.2, 30)?.id).toBe("b");
    expect(plusProche(pts, 46.805, -71.2, 30)).toBeNull();
  });
  it("filtre par rayon", () => {
    expect(dansRayon(pts, 46.8, -71.2, 20).map((p) => p.id)).toEqual(["a", "b"]);
  });
});
