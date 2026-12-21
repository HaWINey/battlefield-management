import { describe, expect, it } from "vitest";
import { changementValeur, cumulerRaison, plusRecentesParCle, valeurComparable } from "./suivi-regles";

describe("H5 — règles du suivi des valeurs acceptées", () => {
  it("valeur comparable selon la cible", () => {
    expect(valeurComparable("PricingPolicy", { typeSoumission: "EXTERIEUR", valeur: 78 })).toBe(78);
    expect(valeurComparable("Material", { prixUnitaire: "30.5" })).toBe(30.5);
    expect(valeurComparable("WorkTask", { tauxProduction: 25 })).toBe(25);
    expect(valeurComparable("Assembly", { prixVenduUnitaire: 14 })).toBe(14);
    expect(valeurComparable("GabaritSoumission", { lignes: ["a", "b"] })).toEqual(["a", "b"]);
    expect(valeurComparable("Ecart", { x: 1 })).toBeNull();
  });

  it("un écart de 2 % ou moins confirme la valeur ; au-delà, la raison donne l'ancienne et la nouvelle", () => {
    expect(changementValeur("PricingPolicy", { valeur: 78 }, { valeur: 79 })).toBeNull();
    const r = changementValeur("PricingPolicy", { valeur: 78 }, { valeur: 100 });
    expect(r).toMatch(/100 au lieu de 78/);
    expect(r).toMatch(/\+28,2 %/);
    expect(changementValeur("Material", { prixUnitaire: 30 }, { prixUnitaire: 20 })).toMatch(/−33,3 %/);
  });

  it("listes de textes : identiques à l'ordre près = confirmées", () => {
    expect(changementValeur("GabaritSoumission", { lignes: ["a", "b"] }, { lignes: ["b", "a"] })).toBeNull();
    expect(changementValeur("GabaritSoumission", { lignes: ["a"] }, { lignes: ["a", "c"] })).toMatch(/1 ligne\(s\) ajoutée\(s\), 0 retirée/);
  });

  it("raisons cumulées sans doublon, la plus récente d'abord", () => {
    expect(cumulerRaison(null, "x")).toBe("x");
    expect(cumulerRaison("x ; y", "z")).toBe("z ; x ; y");
    expect(cumulerRaison("x", "x")).toBe("x");
  });

  it("la plus récente acceptation par clé est seule comparée", () => {
    const v = plusRecentesParCle([
      { id: "1", cle: "a", decideLe: new Date("2026-01-01") },
      { id: "2", cle: "a", decideLe: new Date("2026-02-01") },
      { id: "3", cle: null, decideLe: null },
    ]);
    expect(v.map((x) => x.id).sort()).toEqual(["2", "3"]);
  });
});
