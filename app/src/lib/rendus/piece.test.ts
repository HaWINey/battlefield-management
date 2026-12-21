import { describe, expect, it } from "vitest";
import { legendeRendu, pieceDepuisTexte, retourInterne } from "./piece";

describe("pièce du rendu devinée depuis la demande", () => {
  it("reconnaît les pièces courantes", () => {
    expect(pieceDepuisTexte("Rénovation salle de bain — douche en céramique")).toBe("Salle de bain");
    expect(pieceDepuisTexte("Nouvelle cuisine, armoires shaker")).toBe("Cuisine");
    expect(pieceDepuisTexte("Patio en pavé uni")).toBe("Cour / aménagement extérieur");
    expect(pieceDepuisTexte("Finition du sous-sol")).toBe("Sous-sol");
  });
  it("rien de reconnu → undefined", () => {
    expect(pieceDepuisTexte("Soumission")).toBeUndefined();
    expect(pieceDepuisTexte(null)).toBeUndefined();
  });
});

describe("adresse de retour", () => {
  it("chemin interne seulement", () => {
    expect(retourInterne("/estimations/abc")).toBe("/estimations/abc");
    expect(retourInterne("//evil.com")).toBeNull();
    expect(retourInterne("https://evil.com")).toBeNull();
    expect(retourInterne("/\\evil.com")).toBeNull();
    expect(retourInterne(undefined)).toBeNull();
  });
});

describe("légende d'un rendu", () => {
  it("garde la pièce, retire le préfixe, la date et l'extension", () => {
    expect(legendeRendu("Rendu Cuisine — 21/11/2026.jpg")).toBe("Cuisine");
    expect(legendeRendu("Rendu Cour / aménagement extérieur — 01/02/2026.png")).toBe("Cour / aménagement extérieur");
    expect(legendeRendu("Rendu IA — 21/11/2026.jpg")).toBe("");
  });
});
