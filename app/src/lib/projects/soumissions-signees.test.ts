import { describe, expect, it } from "vitest";
import { ordonnerSignees, sommeAuCent, totauxSignes } from "./soumissions-signees";

describe("soumissions signées d'un projet", () => {
  it("somme au cent, sans dérive des flottants", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sommeAuCent([0.1, 0.2])).toBe(0.3);
    expect(sommeAuCent([3880.41, 1149.75, 114.98])).toBe(5145.14);
    expect(sommeAuCent([])).toBe(0);
  });
  it("totaux : HT, taxes et TTC additionnés ; numéros joints", () => {
    const t = totauxSignes([
      { numero: "SOU-1", sousTotal: 3375, tps: 168.75, tvq: 336.66, total: 3880.41 },
      { numero: "SOU-2", sousTotal: 1000, tps: 50, tvq: 99.75, total: 1149.75 },
    ]);
    expect(t).toEqual({ nombre: 2, sousTotal: 4375, tps: 218.75, tvq: 436.41, total: 5030.16, numeros: "SOU-1 + SOU-2" });
    expect(totauxSignes([])).toMatchObject({ nombre: 0, total: 0, numeros: null });
  });
  it("ordre : soumission du plan d'abord, puis par signature croissante", () => {
    const q = (id: string, d: string) => ({ id, signedAt: new Date(d), createdAt: new Date(d) });
    const l = [q("c", "2026-12-01"), q("a", "2026-10-01"), q("b", "2026-11-01")];
    expect(ordonnerSignees(l).map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(ordonnerSignees(l, "c").map((x) => x.id)).toEqual(["c", "a", "b"]);
    expect(l.map((x) => x.id)).toEqual(["c", "a", "b"]); // entrée non modifiée
  });
});
