import { describe, expect, it } from "vitest";
import { formatCAD, formatDate, formatDateQuebec } from "./utils";

/** Espaces insécables d'Intl ramenées à une espace simple pour comparer. */
const plat = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

describe("formatDateQuebec (L11-15) : jour d'un instant en heure de Québec", () => {
  it("23 h 30 à Québec (hiver, UTC-5) = encore le même jour, pas le lendemain", () => {
    // 17 déc. 04:30 UTC = 16 déc. 23:30 à Québec.
    expect(formatDateQuebec(new Date("2026-12-17T04:30:00Z"))).toBe("16 décembre 2026");
    expect(formatDateQuebec("2026-12-17T04:30:00Z")).toBe("16 décembre 2026");
  });
  it("23 h 30 à Québec (été, UTC-4)", () => {
    expect(formatDateQuebec(new Date("2026-07-02T03:30:00Z"))).toBe("1 juillet 2026");
  });
  it("valeur absente → tiret", () => {
    expect(formatDateQuebec(null)).toBe("—");
    expect(formatDateQuebec(undefined)).toBe("—");
  });
  it("même présentation que formatDate pour un instant de la journée", () => {
    const midi = new Date("2026-06-26T16:00:00Z");
    expect(formatDateQuebec(midi)).toBe(formatDate(midi));
  });
});

describe("formatCAD", () => {
  it("montant en français, 2 décimales", () => {
    expect(plat(formatCAD(1234.5))).toBe("1 234,50 $");
    expect(plat(formatCAD(0.42))).toBe("0,42 $");
  });
});
