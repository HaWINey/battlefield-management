/** Plan 18 : filtre de ciblage par valeur (terrain, bâtiment, total), superficie, année et date d'achat. */
import { describe, expect, it } from "vitest";
import { lireFiltreCible, passeFiltre, filtreVide } from "./portes";

const maison = { valeur: 575000, valeurTerrain: 223000, valeurBatiment: 352000, aireTerrainM2: 656.5, anneeConstruction: 2002, dateInscription: "2010-08-02" };

describe("filtre de ciblage", () => {
  it("lit les paramètres d'URL et ignore les valeurs invalides", () => {
    const f = lireFiltreCible(new URLSearchParams("valeurMin=500000&valeurTerrainMin=abc&aireTerrainMin=600&achatDepuis=2020-01-01&anneeMax=-3"));
    expect(f).toEqual({ valeurMin: 500000, aireTerrainMin: 600, achatDepuis: "2020-01-01" });
    expect(filtreVide(lireFiltreCible(new URLSearchParams("")))).toBe(true);
  });
  it("valeur totale, terrain et bâtiment : bornes min et max", () => {
    expect(passeFiltre(maison, { valeurMin: 500000 })).toBe(true);
    expect(passeFiltre(maison, { valeurMin: 600000 })).toBe(false);
    expect(passeFiltre(maison, { valeurTerrainMin: 200000, valeurBatimentMax: 400000 })).toBe(true);
    expect(passeFiltre(maison, { valeurBatimentMin: 400000 })).toBe(false);
  });
  it("superficie, année et achat récent", () => {
    expect(passeFiltre(maison, { aireTerrainMin: 600, anneeMin: 2000, anneeMax: 2005 })).toBe(true);
    expect(passeFiltre(maison, { achatDepuis: "2024-01-01" })).toBe(false);
  });
  it("une adresse sans la donnée filtrée est exclue ; sans filtre, tout passe", () => {
    const vide = { valeur: null, valeurTerrain: null, valeurBatiment: null, aireTerrainM2: null, anneeConstruction: null, dateInscription: null };
    expect(passeFiltre(vide, { valeurMin: 1 })).toBe(false);
    expect(passeFiltre(vide, {})).toBe(true);
  });
});
