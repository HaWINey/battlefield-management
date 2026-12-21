import { describe, it, expect } from "vitest";
import { cleMemo, fourchettePrix, gammeDuTitre, mesuresPourGamme, proposerGammes, titreAvecGamme, titreSansGamme } from "./gammes";

const mats = [
  { code: "PAVE_ECO", nom: "Pavé éco", categorie: "PAVE" }, { code: "PAVE_MOY", nom: "Pavé moyen", categorie: "PAVE" }, { code: "PAVE_SUP", nom: "Pavé supérieur", categorie: "PAVE" },
  { code: "POLY_SMARTSAND", nom: "SmartSand", categorie: "PAVE" }, { code: "POLY_NEXTGEL", nom: "Nextgel", categorie: "PAVE" }, { code: "GYPSE_12", nom: "Gypse", categorie: "GYPSE" },
];
const pPave = { cle: "materiauPave", type: "materiau" as const, categorie: "PAVE" };

describe("3 gammes — titres", () => {
  it("ajoute, remplace et retire le suffixe de gamme", () => {
    expect(titreAvecGamme("Patio 400 pi²", "ECONOMIQUE")).toBe("Patio 400 pi² — Économique");
    expect(titreAvecGamme("Patio 400 pi² — Standard", "HAUT_DE_GAMME")).toBe("Patio 400 pi² — Haut de gamme");
    expect(titreSansGamme("Patio — Haut de gamme")).toBe("Patio");
  });
  it("lit la gamme à la fin d'une ligne de devis, pas au milieu", () => {
    expect(gammeDuTitre("Option 2 — Patio — Haut de gamme")).toBe("HAUT_DE_GAMME");
    expect(gammeDuTitre("Option 1 — Patio — Économique")).toBe("ECONOMIQUE");
    expect(gammeDuTitre("Option 1 — Standard de qualité")).toBeNull();
    expect(gammeDuTitre("Option 1 — Patio")).toBeNull();
  });
});

describe("3 gammes — matériaux proposés", () => {
  it("grille ECO / MOY / SUP depuis le matériau courant", () => {
    expect(proposerGammes("PATIO_PAVE", pPave, "PAVE_MOY", mats, {})).toEqual({ eco: "PAVE_ECO", haut: "PAVE_SUP" });
  });
  it("hors grille : le matériau courant (rien d'inventé)", () => {
    expect(proposerGammes("PATIO_PAVE", { ...pPave, cle: "materiauPolymere" }, "POLY_SMARTSAND", mats, {})).toEqual({ eco: "POLY_SMARTSAND", haut: "POLY_SMARTSAND" });
  });
  it("le dernier choix gardé passe avant la grille ; un choix disparu ou d'une autre catégorie est ignoré", () => {
    const memo = { [cleMemo("PATIO_PAVE", "materiauPave")]: { eco: "PAVE_ECO", haut: "POLY_NEXTGEL" } };
    expect(proposerGammes("PATIO_PAVE", pPave, "PAVE_MOY", mats, memo).haut).toBe("POLY_NEXTGEL");
    expect(proposerGammes("PATIO_PAVE", pPave, "PAVE_MOY", mats, { [cleMemo("PATIO_PAVE", "materiauPave")]: { eco: "DISPARU", haut: "GYPSE_12" } })).toEqual({ eco: "PAVE_ECO", haut: "PAVE_SUP" });
  });
  it("mesures d'une gamme : seuls les matériaux remplacés changent", () => {
    expect(mesuresPourGamme({ surface: 400, materiauPave: "PAVE_MOY" }, { materiauPave: "PAVE_SUP" })).toEqual({ surface: 400, materiauPave: "PAVE_SUP" });
  });
});

describe("3 gammes — fourchette de prix", () => {
  it("un groupe : minimum et maximum, jamais la somme des 3", () => {
    expect(fourchettePrix([{ numero: 1, groupeGamme: "g", prix: 9000 }, { numero: 2, groupeGamme: "g", prix: 10000 }, { numero: 3, groupeGamme: "g", prix: 14000 }], null)).toEqual({ min: 9000, max: 14000 });
  });
  it("options libres additionnées au groupe ; forfait utilisé pour ses options", () => {
    const o = [{ numero: 1, prix: 2000 }, { numero: 2, groupeGamme: "g", prix: 9000 }, { numero: 3, groupeGamme: "g", prix: 14000 }];
    expect(fourchettePrix(o, null)).toEqual({ min: 11000, max: 16000 });
    expect(fourchettePrix([{ numero: 1, prix: 2000 }, { numero: 4, prix: 3000 }, ...o.slice(1)], { options: [1, 4], prixForfait: 4500 })).toEqual({ min: 13500, max: 18500 });
  });
  it("sans gamme : la somme (ou le forfait), min = max", () => {
    expect(fourchettePrix([{ numero: 1, prix: 2000 }, { numero: 2, prix: 3000 }], null)).toEqual({ min: 5000, max: 5000 });
  });
});
