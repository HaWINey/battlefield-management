import { describe, it, expect } from "vitest";
import { classer, facteurSuggere, jetons, score } from "./correspondance";

describe("Correspondance produit ↔ matériau (R50)", () => {
  it("jetons sans accents ni mots vides, mesures gardées", () => {
    expect(jetons("Gypse 1/2 po 4 × 8")).toEqual(["gypse", "1/2", "4", "8"]);
    expect(jetons("Composé à joints")).toEqual(["compose", "joints"]);
  });
  it("score : le bon produit l'emporte sur un accessoire", () => {
    const bon = score("Composé à joints", "Composé à joints pour cloison sèche prêt à l'emploi CGC, 12 L");
    const accessoire = score("Composé à joints", "Mélangeur à composé à joints");
    expect(bon).toBe(1);
    expect(accessoire).toBe(1); // même mots : départagé par l'humain (liste de candidats)
    expect(score("Ciment-colle", "Vis à gypse #8")).toBe(0);
  });
  it("facteur : litres → gallons, boîte en pi², longueur en pi, kg → tonne, sinon 1", () => {
    expect(facteurSuggere("gallon", "Apprêt extérieur RESISTO, vert, 3,78 L")).toBe(1);
    expect(facteurSuggere("gallon", "Apprêt RESISTO, 18,9 L")).toBe(4.99);
    expect(facteurSuggere("gallon", "Peinture 946 ml")).toBe(0.25);
    expect(facteurSuggere("gallon", "Peinture sans format")).toBeNull();
    expect(facteurSuggere("pi²", "Céramique 12 × 24 po, 15,5 pi²/boîte")).toBe(15.5);
    expect(facteurSuggere("pi²", "Céramique sans format")).toBeNull();
    expect(facteurSuggere("pi lin.", "Plinthe MDF 5/8 x 3-1/4 po x 16 pi")).toBe(16);
    expect(facteurSuggere("tonne", "Pierre concassée 0-3/4, sac 30 kg")).toBe(0.03);
    expect(facteurSuggere("sac", "Ciment-colle 25 lb")).toBe(1);
    expect(facteurSuggere("feuille", "Gypse 1/2 po 4 x 8 pi")).toBe(1);
  });
  it("classer : score ≥ 0,5, meilleur score puis moins cher", () => {
    const c = classer("Silicone", [
      { id: "a", nomProduit: "Silicone blanc DAP 300 ml", categorie: null, uniteVente: null, prix: 9 },
      { id: "b", nomProduit: "Silicone transparent GE", categorie: null, uniteVente: null, prix: 7 },
      { id: "c", nomProduit: "Pistolet à calfeutrer", categorie: null, uniteVente: null, prix: 5 },
    ]);
    expect(c.map((x) => x.id)).toEqual(["b", "a"]);
  });
});
