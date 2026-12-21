import { describe, expect, it } from "vitest";
import { libelleDevis, normaliserTitre } from "./devis-titre";

describe("libelleDevis", () => {
  it("numéro puis titre entre parenthèses ; vide → numéro seul", () => {
    expect(libelleDevis("SOU-2026-0042", "Option A")).toBe("SOU-2026-0042 (Option A)");
    expect(libelleDevis("SOU-2026-0042", null)).toBe("SOU-2026-0042");
    expect(libelleDevis("SOU-2026-0042", "   ")).toBe("SOU-2026-0042");
  });
});

describe("normaliserTitre", () => {
  it("espaces resserrés, vide → null", () => {
    expect(normaliserTitre("  Cuisine   option B ")).toEqual({ titre: "Cuisine option B" });
    expect(normaliserTitre("")).toEqual({ titre: null });
    expect(normaliserTitre(null)).toEqual({ titre: null });
  });
  it("80 caractères au maximum ; format invalide refusé", () => {
    expect(normaliserTitre("x".repeat(80))).toEqual({ titre: "x".repeat(80) });
    expect(normaliserTitre("x".repeat(81))).toEqual({ erreur: "Titre : 80 caractères au maximum (81 saisis)." });
    expect(normaliserTitre(42)).toEqual({ erreur: "Titre : format invalide." });
  });
});
