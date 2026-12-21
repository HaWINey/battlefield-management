import { describe, expect, it } from "vitest";
import { dateCourte, dollars, echelle, pasRond } from "./echelle";

describe("échelle des graphiques", () => {
  it("choisit des pas ronds", () => {
    expect(pasRond(1834)).toBe(2000);
    expect(pasRond(2400)).toBe(2500);
    expect(pasRond(7)).toBe(10);
    expect(pasRond(0)).toBe(1);
  });
  it("couvre min et max avec zéro", () => {
    const e = echelle(-3200, 41687);
    expect(e.bas).toBeLessThanOrEqual(-3200);
    expect(e.haut).toBeGreaterThanOrEqual(41687);
    expect(e.graduations).toContain(0);
    expect(e.graduations.length).toBeLessThanOrEqual(8);
  });
  it("formate en dollars arrondis", () => {
    expect(dollars(12345.67)).toBe("12 346 $");
    expect(dollars(-2300)).toBe("−2 300 $");
    expect(dollars(0)).toBe("0 $");
  });
  it("formate les dates courtes", () => {
    expect(dateCourte("2026-03-12")).toBe("12 mars 2026");
    expect(dateCourte("2026-11-01", false)).toBe("1 nov.");
  });
});
