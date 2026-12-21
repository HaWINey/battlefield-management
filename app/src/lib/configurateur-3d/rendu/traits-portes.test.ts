import { describe, expect, it } from "vitest";
import { traitsFacade } from "./traits-portes";

const porte = { a: 0, b: 18, z0: 4, z1: 34, genre: "bas" as const, cote: false };
const n = (o: Parameters<typeof traitsFacade>[1]) => traitsFacade({ ...porte, genre: undefined }, o).length;

describe("traits des façades du rendu simple (QA 2026-12-05)", () => {
  it("chaque style de porte dessine autre chose", () => {
    const tailles = ["shaker", "shakerMince", "plat", "rainure", "traditionnel"].map((style) => JSON.stringify(traitsFacade({ ...porte, genre: undefined }, { style })));
    expect(new Set(tailles).size).toBe(5);
    expect(n({ style: "plat" })).toBe(4); // le contour seul
    expect(n({ style: "shaker" })).toBe(8);
    expect(n({ style: "traditionnel" })).toBe(12);
    expect(n({ style: "rainure" })).toBeGreaterThan(8);
  });

  it("le style par défaut reste le shaker d'avant (contour + cadre de 2,2 po)", () => {
    const s = traitsFacade({ ...porte, genre: undefined });
    expect(s).toHaveLength(8);
    expect(s[4]).toEqual([2.2, 6.2, 15.8, 6.2]);
  });

  it("une porte vitrée a son reflet", () => {
    expect(n({ style: "plat", vitree: true })).toBeGreaterThan(n({ style: "plat" }));
  });

  it("la poignée suit la forme choisie et reste dans la façade", () => {
    const base = traitsFacade({ ...porte, genre: undefined }, { style: "plat" }).length;
    for (const forme of ["barre", "bouton"]) {
      const s = traitsFacade(porte, { style: "plat", forme });
      expect(s.length).toBe(base + 4);
      for (const [u1, v1, u2, v2] of s) for (const [u, v] of [[u1, v1], [u2, v2]]) {
        expect(u).toBeGreaterThanOrEqual(porte.a - 1e-9); expect(u).toBeLessThanOrEqual(porte.b + 1e-9);
        expect(v).toBeGreaterThanOrEqual(porte.z0 - 1e-9); expect(v).toBeLessThanOrEqual(porte.z1 + 1e-9);
      }
    }
    expect(traitsFacade(porte, { style: "plat", forme: "encastree" }).length).toBe(base + 1);
    // poignée du côté opposé à la charnière
    const droite = traitsFacade({ ...porte, genre: "haut" }, { style: "plat", forme: "barre" }).at(-1)!;
    const gauche = traitsFacade({ ...porte, genre: "haut", cote: true }, { style: "plat", forme: "barre" }).at(-1)!;
    expect(droite[0]).toBeGreaterThan(9);
    expect(gauche[0]).toBeLessThan(9);
  });
});
