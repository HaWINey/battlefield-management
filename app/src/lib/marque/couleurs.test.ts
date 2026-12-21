import { describe, expect, it } from "vitest";
import { contraste, diagnostiquerContraste, hexCourt, hexVersTslCss, normaliserHex, rvbVersHex, texteSur, tslVersRvb, rvbVersTsl, hexVersRvb, variantePourTexte, SEUIL_AA } from "./couleurs";

describe("couleurs", () => {
  it("normalise et convertit", () => {
    expect(normaliserHex("#ABC")).toBe("#aabbcc");
    expect(normaliserHex("d04c6c")).toBe("#d04c6c");
    expect(normaliserHex("rouge")).toBeNull();
    expect(normaliserHex("#12345")).toBeNull();
    expect(hexCourt("#ffffff")).toBe("#fff");
    expect(hexCourt("#d04c6c")).toBe("#d04c6c");
    for (const h of ["#d04c6c", "#225588", "#fff3b0", "#000000", "#ffffff", "#7f7f7f"]) {
      expect(rvbVersHex(tslVersRvb(rvbVersTsl(hexVersRvb(h))))).toBe(h);
    }
    expect(hexVersTslCss("#ffffff")).toBe("0 0% 100%");
  });

  it("contraste WCAG", () => {
    expect(contraste("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contraste("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });

  it("R19/R20 : marque jaune pâle → texte noir sur le bouton, liens assombris, avertissement", () => {
    const d = diagnostiquerContraste("#fff3b0");
    expect(d.texteSurPrimaire).toBe("#000000");
    expect(d.primaireLisibleSurBlanc).toBe(false);
    expect(d.lien).not.toBe("#fff3b0");
    expect(contraste(d.lien, "#ffffff")).toBeGreaterThanOrEqual(SEUIL_AA);
    expect(d.avertissements.join(" ")).toMatch(/peu lisible/);
  });

  it("couleur foncée : texte blanc, lien = la couleur elle-même, aucun avertissement", () => {
    const d = diagnostiquerContraste("#163a5f");
    expect(d.texteSurPrimaire).toBe("#ffffff");
    expect(d.lien).toBe("#163a5f");
    expect(d.avertissements).toEqual([]);
    expect(texteSur("#ffffff")).toBe("#000000");
    expect(variantePourTexte("#b23a58")).toBe("#b23a58");
  });
});
