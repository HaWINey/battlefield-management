import { describe, it, expect } from "vitest";
import { typeDepuisTexte } from "./type-depuis-texte";

describe("Type de soumission deviné", () => {
  it("cuisine / salle de bain → rénovation intérieure ; pavé, patio ou rien → extérieur", () => {
    expect(typeDepuisTexte("Rénovation complète de la salle de bain, céramique et vanité")).toBe("RENOVATION_INTERIEURE");
    expect(typeDepuisTexte("Refaire les armoires de cuisine")).toBe("RENOVATION_INTERIEURE");
    expect(typeDepuisTexte("Patio en pavé uni 15 × 12")).toBe("EXTERIEUR");
    expect(typeDepuisTexte("Entrée en pavé et peinture du cabanon")).toBe("EXTERIEUR");
    expect(typeDepuisTexte("")).toBe("EXTERIEUR");
  });
});
