/** Plan 18, ticket T1.5 (chantier B) : couleurs utilitaires des épingles. */
import { describe, expect, it } from "vitest";
import { assombrir, contourEpingle, couleurTentatives, couleurTexteSur, eclaircir, GRIS_REPLI, lireHex, luminance, ratioContraste } from "./couleurs";

describe("couleurs", () => {
  it("lit #rgb et #rrggbb", () => {
    expect(lireHex("#fff")).toEqual([255, 255, 255]);
    expect(lireHex("#16A34A")).toEqual([22, 163, 74]);
    expect(lireHex("vert")).toBeNull();
  });

  it("contraste WCAG : noir sur blanc = 21", () => {
    expect(ratioContraste("#000", "#fff")).toBeCloseTo(21, 5);
    expect(ratioContraste("#777", "#777")).toBeCloseTo(1, 5);
    expect(luminance("#ffffff")).toBeCloseTo(1);
  });

  it("choisit le texte le plus lisible", () => {
    expect(couleurTexteSur("#ffffff")).toBe("#111827");
    expect(couleurTexteSur("#1e3a8a")).toBe("#ffffff");
    expect(couleurTexteSur("#facc15")).toBe("#111827");
  });

  it("assombrit et éclaircit", () => {
    expect(assombrir("#ffffff", 1)).toBe("#000000");
    expect(assombrir("#ffffff", 0)).toBe("#ffffff");
    expect(eclaircir("#000000", 0.5)).toBe("#808080");
    expect(luminance(assombrir("#9ca3af", 0.3))).toBeLessThan(luminance("#9ca3af"));
  });

  it("gris plus foncé à chaque tentative, plafonné à 3", () => {
    const l = [1, 2, 3, 4].map((n) => luminance(couleurTentatives("#9ca3af", n)));
    expect(l[1]).toBeLessThan(l[0]);
    expect(l[2]).toBeLessThan(l[1]);
    expect(l[3]).toBeCloseTo(l[2]);
    expect(couleurTentatives("pas une couleur", 1)).toBe(GRIS_REPLI);
  });

  it("contour : noir en plein soleil", () => {
    expect(contourEpingle("#ffffff", true)).toBe("#000000");
    expect(contourEpingle("#111827")).toBe("#ffffff");
  });
});
