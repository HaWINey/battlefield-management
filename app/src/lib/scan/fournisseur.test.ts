/** Scanner de factures — mémoire du fournisseur : nom comparable, choix exact / alias / proche, habitudes (code PUR). */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/receipt-ai", () => ({ EXPENSE_CATEGORIES: [{ label: "Matériaux & Fournitures", numero: "5000" }] }));

import { choisirFournisseur, habitude, normaliserNomFournisseur, procheNom } from "./fournisseur";

describe("normaliserNomFournisseur", () => {
  it("minuscules, sans accents ni ponctuation", () => {
    expect(normaliserNomFournisseur("Matériaux Laurentiens")).toBe("materiaux laurentiens");
    expect(normaliserNomFournisseur("BMR — Matco, Ltée.")).toBe("bmr matco");
  });
  it("sans forme juridique ni numéro de succursale", () => {
    expect(normaliserNomFournisseur("Home Depot #7051")).toBe("home depot");
    expect(normaliserNomFournisseur("RONA inc.")).toBe("rona");
    expect(normaliserNomFournisseur("Patrick Morin - Succ. 12")).toBe("patrick morin");
    expect(normaliserNomFournisseur("Canac Enr. no 34")).toBe("canac");
  });
  it("& devient « et », vide reste vide", () => {
    expect(normaliserNomFournisseur("Gendron & Fils")).toBe("gendron et fils");
    expect(normaliserNomFournisseur("  #123 inc ")).toBe("");
  });
});

describe("choisirFournisseur", () => {
  const vendors = [
    { id: "v1", nom: "Home Depot", alias: [], actif: true },
    { id: "v2", nom: "Matériaux Patrick Morin", alias: ["PATRICK MORIN ST-AUGUSTIN"], actif: true },
    { id: "v3", nom: "Canadian Tire", alias: [], actif: true },
  ];
  it("exact malgré la succursale", () => {
    expect(choisirFournisseur("THE HOME DEPOT #7051", vendors)).toMatchObject({ vendor: { id: "v1" }, correspondance: "PROCHE" });
    expect(choisirFournisseur("HOME DEPOT #7051", vendors)).toMatchObject({ vendor: { id: "v1" }, correspondance: "EXACT" });
  });
  it("alias déjà vu", () => {
    expect(choisirFournisseur("Patrick Morin St-Augustin", vendors)).toMatchObject({ vendor: { id: "v2" }, correspondance: "ALIAS" });
  });
  it("nom proche (faute de frappe, nom plus long)", () => {
    expect(choisirFournisseur("Canadian Tyre", vendors)).toMatchObject({ vendor: { id: "v3" }, correspondance: "PROCHE" });
    expect(choisirFournisseur("Inconnu Quincaillerie", vendors)).toBeNull();
  });
  it("procheNom : inclusion d'une enseigne dans un nom plus long", () => {
    expect(procheNom("rona", "rona l entrepot")).toBeGreaterThanOrEqual(0.8);
  });
});

describe("habitude", () => {
  it("valeur à 60 % ou plus (au moins 2 fois)", () => {
    expect(habitude(["a", "a", "a", "b", "c"])).toBe("a");
    expect(habitude(["a", "a", "b", "c"])).toBeNull();
    expect(habitude(["a"])).toBeNull();
    expect(habitude(["a", null, "a", undefined])).toBe("a");
  });
});
