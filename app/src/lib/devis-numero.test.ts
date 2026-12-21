import { describe, expect, it } from "vitest";
import { NumeroDevisPrisError, messageEchecCreationDevis, numeroSuivant } from "./devis-numero";

const prod = [...Array(35).keys()].map((i) => `SOU-2026-${String(i + 1).padStart(4, "0")}`)
  .concat(["SOU-2026-0037", "SOU-2026-0038", "SOU-2026-0039", "SOU-2026-0040", "SOU-2026-0041", "SOU-2026-0042", "SOU-2026-0043"]);

describe("numeroSuivant — plus grand numéro de l'année + 1", () => {
  it("état réel de la prod (42 devis, trou à 0036) → SOU-2026-0044, pas 0043", () => {
    expect(prod).toHaveLength(42);
    expect(numeroSuivant(prod, 2026)).toBe("SOU-2026-0044");
  });
  it("un trou n'est jamais rebouché", () => {
    expect(numeroSuivant(["SOU-2026-0001", "SOU-2026-0005"], 2026)).toBe("SOU-2026-0006");
  });
  it("aucun devis de l'année → 0001 ; les autres années et formats sont ignorés", () => {
    expect(numeroSuivant([], 2027)).toBe("SOU-2027-0001");
    expect(numeroSuivant(["SOU-2026-0099", "SOU-2027-0002", "SOU-2027-ABCD", "FAC-2027-0050"], 2027)).toBe("SOU-2027-0003");
  });
  it("au-delà de 9999 : le numéro s'allonge sans collision", () => {
    expect(numeroSuivant(["SOU-2026-9999"], 2026)).toBe("SOU-2026-10000");
  });
});

describe("messages en français", () => {
  it("jamais le texte technique de Prisma", () => {
    const m = messageEchecCreationDevis(new Error("Invalid `prisma.quote.create()` invocation: Unique constraint failed"));
    expect(m).not.toMatch(/prisma|invocation|Unique/i);
    expect(m).toMatch(/Rien n'a été enregistré/);
    expect(messageEchecCreationDevis(new NumeroDevisPrisError("x"))).toMatch(/nouveau numéro sera attribué/);
  });
});
