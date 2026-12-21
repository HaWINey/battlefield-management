import { describe, expect, it } from "vitest";
import { ajouterEtage, deplacerEtage, ETAGE_PAR_DEFAUT, ETAGES_MAX, lireEtages, lireNord, lirePlacement, nomValide, renommerEtage, retirerEtage, type EtageMaison } from "./plan-maison";

const deux: EtageMaison[] = [{ id: "e1", nom: "Rez-de-chaussée", ordre: 0 }, { id: "e2", nom: "Étage", ordre: 1 }];

describe("étages", () => {
  it("lecture tolérante : invalides écartés, tri, au moins un étage", () => {
    expect(lireEtages(null)).toEqual([ETAGE_PAR_DEFAUT]);
    expect(lireEtages([{ id: "e2", nom: "Étage", ordre: 5 }, { id: "x", nom: "Mauvais" }, { id: "e1", nom: " Rez ", ordre: 1 }, { id: "e1", nom: "Doublon" }]))
      .toEqual([{ id: "e1", nom: "Rez", ordre: 0 }, { id: "e2", nom: "Étage", ordre: 1 }]);
  });

  it("ajouter : identifiant suivant, nom proposé libre, limite", () => {
    const r = ajouterEtage(deux);
    expect(r).toEqual({ id: "e3", etages: [...deux, { id: "e3", nom: "Sous-sol", ordre: 2 }] });
    expect(ajouterEtage(deux, "  Garage  ")).toMatchObject({ id: "e3", etages: expect.arrayContaining([{ id: "e3", nom: "Garage", ordre: 2 }]) });
    const plein = Array.from({ length: ETAGES_MAX }, (_, i) => ({ id: `e${i + 1}`, nom: `É${i}`, ordre: i }));
    expect(ajouterEtage(plein)).toHaveProperty("erreur");
  });

  it("renommer, retirer (vide seulement), déplacer", () => {
    expect(renommerEtage(deux, "e2", "Haut")).toEqual([deux[0], { ...deux[1], nom: "Haut" }]);
    expect(renommerEtage(deux, "e9", "Haut")).toHaveProperty("erreur");
    expect(renommerEtage(deux, "e2", "   ")).toHaveProperty("erreur");
    expect(retirerEtage(deux, "e2", 1)).toHaveProperty("erreur");
    expect(retirerEtage([deux[0]], "e1", 0)).toHaveProperty("erreur");
    expect(retirerEtage(deux, "e1", 0)).toEqual([{ id: "e2", nom: "Étage", ordre: 0 }]);
    expect(deplacerEtage(deux, "e2", -1)).toEqual([{ ...deux[1], ordre: 0 }, { ...deux[0], ordre: 1 }]);
    expect(deplacerEtage(deux, "e1", -1)).toEqual(deux);
  });

  it("nom valide", () => {
    expect(nomValide("  Plan   du  rez ")).toBe("Plan du rez");
    expect(nomValide(3)).toBeNull();
    expect(nomValide("x".repeat(100))).toHaveLength(60);
  });
});

describe("pose d'une pièce", () => {
  it("mm entiers, rotation ramenée entre 0 et 360°, miroir booléen", () => {
    expect(lirePlacement({ xMm: 1200.4, yMm: -300.6, rotationDeg: -90, miroir: true })).toEqual({ xMm: 1200, yMm: -301, rotationDeg: 270, miroir: true });
    expect(lirePlacement({ xMm: 0, yMm: 0 })).toEqual({ xMm: 0, yMm: 0, rotationDeg: 0, miroir: false });
    expect(lirePlacement({ xMm: 0, yMm: 0, rotationDeg: 720 })?.rotationDeg).toBe(0);
  });

  it("refus des valeurs douteuses", () => {
    expect(lirePlacement(null)).toBeNull();
    expect(lirePlacement({ xMm: "12", yMm: 0 })).toBeNull();
    expect(lirePlacement({ xMm: 2_000_000, yMm: 0 })).toBeNull();
    expect(lirePlacement({ xMm: 0, yMm: 0, rotationDeg: Number.NaN })).toBeNull();
    expect(lirePlacement({ xMm: 0, yMm: 0, miroir: "oui" })).toBeNull();
  });

  it("nord", () => {
    expect(lireNord(null)).toBeNull();
    expect(lireNord(-15)).toBe(345);
    expect(lireNord("15")).toBeUndefined();
  });
});
