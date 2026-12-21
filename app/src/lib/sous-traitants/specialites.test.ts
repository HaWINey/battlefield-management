import { describe, it, expect } from "vitest";
import { normaliserSpecialite, specialiteDepuisRbq, statutReferencement, SPECIALITES } from "./specialites";

describe("normaliserSpecialite", () => {
  it("fusionne les doublons de casse et de libellé", () => {
    for (const s of ["designer intérieur", "Designer Intérieur", "Designer", "Designer intérieur"])
      expect(normaliserSpecialite(s)).toBe("Designer intérieur");
  });
  it("ramène les anciens libellés libres", () => {
    expect(normaliserSpecialite("gyspe, platre, peinture")).toBe("Peintre");
    expect(normaliserSpecialite("plâtrier")).toBe("Plâtrier");
    expect(normaliserSpecialite("Système intérieur")).toBe("Gypse / tirage de joints");
    expect(normaliserSpecialite("comptoir")).toBe("Comptoirs");
    expect(normaliserSpecialite("Ébénesterie")).toBe("Ébéniste / fabricant d'armoires");
    expect(normaliserSpecialite("Armoires")).toBe("Ébéniste / fabricant d'armoires");
    expect(normaliserSpecialite("fournisseur d'armoires de cuisine")).toBe("Fournisseur d'armoires");
    expect(normaliserSpecialite("plomberie")).toBe("Plombier");
    expect(normaliserSpecialite("homme à tout faire")).toBe("Homme à tout faire");
    expect(normaliserSpecialite("Handyman")).toBe("Homme à tout faire");
    expect(normaliserSpecialite("porte de douche en verre")).toBe("Vitres de douche / verre");
    expect(normaliserSpecialite("installation d'armoires")).toBe("Installateur d'armoires / meubles");
    expect(normaliserSpecialite("installation meuble-lavabo")).toBe("Installateur d'armoires / meubles");
    expect(normaliserSpecialite("construction")).toBe("Autre");
    expect(normaliserSpecialite(null)).toBe("Autre");
  });
  it("garde une valeur déjà dans la liste", () => {
    for (const s of SPECIALITES) expect(normaliserSpecialite(s)).toBe(s);
  });
});

describe("specialiteDepuisRbq", () => {
  it("prend le code le plus spécialisé", () => {
    expect(specialiteDepuisRbq(["1.2", "9", "15.5"])).toBe("Plombier");
    expect(specialiteDepuisRbq(["4.2", "9"])).toBe("Céramique / carrelage");
    expect(specialiteDepuisRbq(["16"])).toBe("Électricien");
  });
  it("frontière de code : 15 n'attrape pas 150, 1.6 n'est pas 16", () => {
    expect(specialiteDepuisRbq(["1.6"])).toBe("Autre");
    expect(specialiteDepuisRbq(["15.7"])).toBe("Ventilation / chauffage");
  });
  it("plâtrier selon le nom", () => {
    expect(specialiteDepuisRbq(["9"], "Plâtrage Fictif inc.")).toBe("Plâtrier");
    expect(specialiteDepuisRbq(["9"], "Gypse Pro")).toBe("Gypse / tirage de joints");
  });
});

describe("statutReferencement", () => {
  const base = { statut: "NOUVEAU", emailOptOut: false, derniereReponseAt: null, ententes: [] as { statut: string }[] };
  it("entente signée l'emporte", () => {
    expect(statutReferencement({ ...base, statut: "INACTIF", ententes: [{ statut: "SIGNEE" }] }).label).toBe("Entente signée");
  });
  it("refus", () => {
    expect(statutReferencement({ ...base, emailOptOut: true }).ton).toBe("refus");
    expect(statutReferencement({ ...base, statut: "INACTIF" }).label).toBe("Refusé / arrêté");
    expect(statutReferencement({ ...base, statut: "CONTACTE", ententes: [{ statut: "ANNULEE" }] }).label).toBe("Entente annulée");
  });
  it("en cours", () => {
    expect(statutReferencement({ ...base, statut: "CONTACTE" }).label).toBe("Contacté");
    expect(statutReferencement({ ...base, statut: "CONTACTE", derniereReponseAt: new Date() }).label).toBe("Contacté, a répondu");
    expect(statutReferencement(base).label).toBe("Pas encore contacté");
  });
});
