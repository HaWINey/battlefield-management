import { describe, expect, it } from "vitest";
import { correspond, filtrer, normaliserRecherche } from "./recherche-texte";

describe("recherche des listes cherchables", () => {
  it("ignore majuscules et accents", () => {
    expect(normaliserRecherche("  Céramique  ÉTÉ ")).toBe("ceramique ete");
    expect(correspond("Céramique", "ceramique")).toBe(true);
    expect(correspond("ceramique", "CÉRAMIQUE")).toBe(true);
  });
  it("trouve n'importe quelle partie du texte", () => {
    expect(correspond("Finitions Essai Marco Essai Homme à tout faire", "marco")).toBe(true);
    expect(correspond("Finitions Essai Marco Essai", "ess")).toBe(true);
    expect(correspond("Finitions Essai", "marco")).toBe(false);
  });
  it("plusieurs mots : tous doivent se trouver, dans n'importe quel ordre", () => {
    expect(correspond("Marco Essai — Homme à tout faire", "tout marco")).toBe(true);
    expect(correspond("Marco Essai — Homme à tout faire", "marco plombier")).toBe(false);
  });
  it("requête vide = tout ; libellés qui commencent par la requête d'abord", () => {
    const l = [{ n: "Plancher Marco" }, { n: "Marco Essai" }, { n: "Autre" }];
    expect(filtrer(l, "", (e) => e.n, (e) => e.n)).toHaveLength(3);
    expect(filtrer(l, "marco", (e) => e.n, (e) => e.n).map((e) => e.n)).toEqual(["Marco Essai", "Plancher Marco"]);
  });
});
