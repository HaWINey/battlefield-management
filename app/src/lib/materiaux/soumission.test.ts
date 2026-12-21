import { describe, expect, it } from "vitest";
import type { Parametre } from "@/lib/estimate/types";
import { appliquerMateriaux, choixPourSoumission } from "./soumission";

const materiaux = {
  CER_METRO: { nom: "Céramique métro blanche", categorie: "CERAMIQUE" },
  CER_BETON: { nom: "Porcelaine effet béton", categorie: "CERAMIQUE" },
  PEINT_BLANC: { nom: "Peinture blanc chaud", categorie: "PEINTURE" },
};
const parametres: Record<string, Parametre[]> = {
  DOSSERET: [{ cle: "materiau_dosseret", type: "materiau", libelle: "Céramique du dosseret", categorie: "CERAMIQUE" }],
  PLANCHER_CER: [{ cle: "carreau", type: "materiau", libelle: "Carreau", categorie: "CERAMIQUE" }],
  PEINTURE: [{ cle: "peinture", type: "materiau", categorie: "PEINTURE" }, { cle: "surface", type: "nombre" }],
};
const ligne = (id: string, code: string, nom: string, gamme: string | null = null) => ({ id, assemblyCode: code, nomAssemblage: nom, mesures: { surface: 100 }, gammeOption: gamme });

describe("planche → estimation", () => {
  it("une seule candidate par catégorie : appliquée ; gammes Éco/Haut intouchées", () => {
    const r = appliquerMateriaux({
      planches: [{ id: "p", nom: "Cuisine", piece: "CUISINE", style: null, elements: [{ cle: "peinture", description: "blanc chaud", materialCode: "PEINT_BLANC" }] }],
      lignes: [ligne("l1", "PEINTURE", "Peinture murs"), ligne("l2", "PEINTURE", "Peinture murs", "HAUT_DE_GAMME")],
      parametres, materiaux,
    });
    expect(r.maj).toEqual([{ ligneId: "l1", mesures: { surface: 100, peinture: "PEINT_BLANC" } }]);
    expect(r.aRelier).toEqual([]);
  });

  it("plusieurs candidates : le mot de l'élément dans le paramètre départage, sinon rien n'est deviné", () => {
    const planches = [
      { id: "c", nom: "Cuisine", piece: "CUISINE", style: null, elements: [{ cle: "dosseret", description: "métro", materialCode: "CER_METRO" }] },
      { id: "s", nom: "Salle de bain", piece: "SALLE_DE_BAIN", style: null, elements: [{ cle: "plancher", description: "béton", materialCode: "CER_BETON" }] },
    ];
    const r = appliquerMateriaux({ planches, lignes: [ligne("l1", "DOSSERET", "Dosseret de céramique"), ligne("l2", "PLANCHER_CER", "Plancher de céramique")], parametres, materiaux });
    expect(r.maj).toEqual([
      { ligneId: "l1", mesures: { surface: 100, materiau_dosseret: "CER_METRO" } },
      { ligneId: "l2", mesures: { surface: 100, carreau: "CER_BETON" } },
    ]);
    const ambigu = appliquerMateriaux({ planches, lignes: [ligne("l3", "PLANCHER_CER", "Céramique")], parametres: { PLANCHER_CER: [{ cle: "carreau", type: "materiau", categorie: "CERAMIQUE" }] }, materiaux });
    expect(ambigu.maj).toEqual([]);
    expect(ambigu.aRelier).toHaveLength(2);
  });

  it("élément décrit sans matériau du catalogue : à relier", () => {
    const r = appliquerMateriaux({ planches: [{ id: "p", nom: "Cuisine", piece: "CUISINE", style: null, elements: [{ cle: "comptoir", description: "quartz blanc" }] }], lignes: [], parametres, materiaux });
    expect(r.aRelier).toEqual(["Comptoir : quartz blanc"]);
  });

  it("section du PDF : pièce et style, éléments décrits en mots", () => {
    const g = choixPourSoumission([{ id: "p", nom: "Cuisine", piece: "CUISINE", style: "moderne", elements: [{ cle: "armoires", description: "shaker blanc" }, { cle: "plancher", description: "", materialCode: "X" }] }]);
    expect(g).toEqual([{ titre: "Cuisine — style moderne", lignes: [{ libelle: "Armoires", description: "shaker blanc" }] }]);
    expect(choixPourSoumission([{ id: "p", nom: "Cuisine", piece: "CUISINE", style: null, elements: [] }])).toEqual([]);
  });

  it("une seule candidate qui ne correspond pas à l'élément nommé par la recette : rien n'est placé", () => {
    const r = appliquerMateriaux({
      planches: [{ id: "c", nom: "Cuisine", piece: "CUISINE", style: null, elements: [{ cle: "dosseret", description: "métro", materialCode: "CER_METRO" }] }],
      lignes: [ligne("l1", "PLANCHER_CER", "Céramique de plancher"), ligne("l2", "DOUCHE", "Céramique murale de douche")],
      parametres: { ...parametres, DOUCHE: [{ cle: "materiauCeramique", type: "materiau", categorie: "CERAMIQUE" }] },
      materiaux,
    });
    expect(r.maj).toEqual([]);
    expect(r.aRelier).toHaveLength(1);
  });
});
