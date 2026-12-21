import { describe, expect, it } from "vitest";
import { afficherEcart, afficherMesure, lireMesure } from "./mesure-libre";

describe("lireMesure — pieds et pouces, pouces seuls, métrique", () => {
  it.each([
    ["12' 7 1/2\"", 3848, "pi-po"],
    ["12'7 1/2", 3848, "pi-po"],
    ["12 pi 7 1/2 po", 3848, "pi-po"],
    ["12'", 3658, "pi-po"],
    ["12' 0\"", 3658, "pi-po"],
    ["8'", 2438, "pi-po"],
    ["151 1/2", 3848, "po"],
    ["151 1/2\"", 3848, "po"],
    ["151,5", 3848, "po"],
    ["151.5 po", 3848, "po"],
    ["60", 1524, "po"],
    ["3/4", 19, "po"],
    ["383 cm", 3830, "cm"],
    ["383cm", 3830, "cm"],
    ["97,5 cm", 975, "cm"],
    ["3,83 m", 3830, "m"],
    ["3.848 m", 3848, "m"],
    ["3830 mm", 3830, "cm"],
  ] as const)("« %s » → %i mm (%s)", (texte, mm, unite) => {
    expect(lireMesure(texte)).toEqual({ mm, unite });
  });

  it.each(["", "   ", "abc", "12'' 3", "1/0", "7 1/0", "0", "0 cm", "-3", "12' abc", "200 m", "3,8,3 m"])("refuse « %s »", (t) => {
    expect(lireMesure(t)).toBeNull();
  });
});

describe("afficherMesure — dans l'unité tapée", () => {
  it("pieds-pouces au 1/8 po", () => {
    expect(afficherMesure(3848, "pi-po")).toBe(`12' 7 1/2"`);
    expect(afficherMesure(3658, "pi-po")).toBe(`12'`);
    expect(afficherMesure(254, "pi-po")).toBe(`10"`);
  });
  it("pouces", () => expect(afficherMesure(3848, "po")).toBe(`151 1/2"`));
  it("cm et m (virgule décimale)", () => {
    expect(afficherMesure(3830, "cm")).toBe("383 cm");
    expect(afficherMesure(975, "cm")).toBe("97,5 cm");
    expect(afficherMesure(3848, "m")).toBe("3,848 m");
  });
  it("aller-retour : ce qu'on tape se relit pareil", () => {
    for (const t of [`12' 7 1/2"`, `9' 3/8"`, `151 1/2"`, "383 cm", "3,83 m"]) {
      const l = lireMesure(t)!;
      expect(afficherMesure(l.mm, l.unite)).toBe(t);
    }
  });
  it("écart de fermeture en clair", () => {
    expect(afficherEcart(40, "cm")).toBe("4 cm");
    expect(afficherEcart(38, "pi-po")).toBe(`1 1/2"`);
  });
});
