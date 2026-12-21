/** Plan 18, tickets T1.5 et T3.1 (chantier B) : géométrie de la carte. */
import { describe, expect, it } from "vitest";
import { aireM2, cerclePrecision, dansAnneau, degresParPixel, fermerPolygone, initiales, pointEtiquette, simplifierTrace, sommetsDe, type Position } from "./geometrie";

describe("geometrie", () => {
  it("cercle de précision : fermé, au bon rayon", () => {
    const c = cerclePrecision(46.8, -71.2, 100, 32);
    const a = c.coordinates[0];
    expect(a).toHaveLength(33);
    expect(a[0]).toEqual(a[32]);
    expect(aireM2(c)).toBeGreaterThan(Math.PI * 100 * 100 * 0.97);
    expect(aireM2(c)).toBeLessThan(Math.PI * 100 * 100 * 1.01);
  });

  it("fermerPolygone : anneau fermé, antihoraire, doublons retirés, < 3 sommets → null", () => {
    const horaire: Position[] = [[0, 0], [0, 1], [1, 1], [1, 1], [1, 0]];
    const p = fermerPolygone(horaire)!;
    const a = p.coordinates[0];
    expect(a).toHaveLength(5);
    expect(a[0]).toEqual(a[4]);
    // antihoraire : (0,0) → (1,0) → (1,1) → (0,1)
    expect(a[1]).toEqual([1, 0]);
    expect(fermerPolygone([[0, 0], [1, 1]])).toBeNull();
    expect(fermerPolygone([[0, 0], [1, 1], [0, 0]])).toBeNull();
    expect(sommetsDe(p)).toHaveLength(4);
  });

  it("simplifie un tracé à main levée", () => {
    const trace: Position[] = Array.from({ length: 200 }, (_, i) => [-71.2 + i * 0.00001, 46.8 + (i % 2) * 0.0000001]);
    const s = simplifierTrace(trace, degresParPixel(16) * 4);
    expect(s.length).toBeLessThan(5);
    expect(s[0]).toEqual(trace[0]);
    expect(s[s.length - 1]).toEqual(trace[199]);
  });

  it("étiquette : au centre d'un carré, et dedans pour une forme en U", () => {
    const carre = fermerPolygone([[0, 0], [2, 0], [2, 2], [0, 2]])!;
    expect(pointEtiquette(carre)).toEqual([1, 1]);
    const u = fermerPolygone([[0, 0], [3, 0], [3, 3], [2, 3], [2, 1], [1, 1], [1, 3], [0, 3]])!;
    const e = pointEtiquette(u)!;
    expect(dansAnneau(e, u.coordinates[0] as Position[])).toBe(true);
  });

  it("initiales", () => {
    expect(initiales("Jo Tremblay")).toBe("JT");
    expect(initiales("marie-ève gagnon")).toBe("MG");
    expect(initiales("Jo")).toBe("JO");
    expect(initiales("  ")).toBe("?");
  });
});
