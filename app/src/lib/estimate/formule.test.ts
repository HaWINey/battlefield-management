import { describe, it, expect } from "vitest";
import { evaluer, evaluerNombre, verifierFormule, analyser } from "./formule";

const v = { surface: 400, epaisseurPo: 8, coupes: "moyen", geotextile: true, piCubeParM3: 35.3147, densitePierreTm3: 1.7, compactionPierre: 1.15 };

describe("R2 — évaluateur de formules sûr", () => {
  it("R2 — arithmétique, priorité, parenthèses", () => {
    expect(evaluerNombre("1 + 2 * 3", {})).toBe(7);
    expect(evaluerNombre("(1 + 2) * 3", {})).toBe(9);
    expect(evaluerNombre("-surface / 4", v)).toBe(-100);
    expect(evaluerNombre("10 % 4", {})).toBe(2);
  });
  it("R2 — formule de la pierre du plan (R4)", () => {
    const t = evaluerNombre("surface * epaisseurPo / 12 / piCubeParM3 * densitePierreTm3 * compactionPierre", v);
    expect(t).toBeCloseTo((400 * 8) / 12 / 35.3147 * 1.7 * 1.15, 6);
  });
  it("R2 — ternaires, chaînes, booléens, comparaisons", () => {
    expect(evaluerNombre("coupes=='beaucoup' ? 0.10 : coupes=='moyen' ? 0.07 : 0.05", v)).toBe(0.07);
    expect(evaluerNombre("geotextile ? surface * 1.15 : 0", v)).toBeCloseTo(460);
    expect(evaluer("surface >= 400 && !geotextile", v)).toBe(false);
    expect(evaluerNombre("if(coupes == \"moyen\", 1, 2)", v)).toBe(1);
  });
  it("R2 — fonctions permises", () => {
    expect(evaluerNombre("ceil(400 / 60)", {})).toBe(7);
    expect(evaluerNombre("ceil(15.000000001)", {})).toBe(15); // pas d'arrondi parasite
    expect(evaluerNombre("round(2.345, 2)", {})).toBe(2.35);
    expect(evaluerNombre("max(1, 5, 3) + min(4, 2)", {})).toBe(7);
  });
  it("R2 — formule malveillante refusée à l'enregistrement", () => {
    expect(verifierFormule("process.exit()", {})).toMatch(/caractère interdit|fonction inconnue/);
    expect(verifierFormule("constructor.constructor('x')()", {})).not.toBeNull();
    expect(verifierFormule("require('fs')", {})).toMatch(/fonction inconnue/);
    expect(verifierFormule("this", {})).toMatch(/variable inconnue/);
    expect(verifierFormule("__proto__", {})).toMatch(/variable inconnue/);
    expect(verifierFormule("toString", {})).toMatch(/variable inconnue/);
    expect(verifierFormule("surface; 1", v)).toMatch(/caractère interdit/);
    expect(verifierFormule("1".repeat(600), {})).toMatch(/trop longue/);
    expect(verifierFormule("(".repeat(60) + "1" + ")".repeat(60), {})).toMatch(/imbriquée/);
  });
  it("R2 — erreurs lisibles : variable inconnue, division par zéro, syntaxe", () => {
    expect(verifierFormule("surfac * 2", v)).toBe("variable inconnue « surfac »");
    expect(verifierFormule("1 / (surface - 400)", v)).toBe("division par zéro");
    expect(verifierFormule("1 +", {})).toMatch(/incomplète/);
    expect(() => analyser("ceil()")).toThrow(/argument/);
    expect(verifierFormule("surface * 2", v)).toBeNull();
  });
});
