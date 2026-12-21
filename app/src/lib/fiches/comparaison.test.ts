import { describe, it, expect } from "vitest";
import { CUISINE } from "./exemples";
import { CLE_PIECE, cleValide, colonne, colonnesParDefaut, resumeDifferences } from "./comparaison";
import type { VarianteSaisie } from "./variantes";

const V = (p: Partial<VarianteSaisie>): VarianteSaisie => ({
  id: "v1", nom: "Option A", ordre: 1, partirDeZero: false, finiArmoires: null, finiComptoir: null, finiPlancher: null,
  notes: null, mursRetires: [], elementsRetires: [], elements: [], ...p,
});
const armoire = { ref: "p1", type: "ARMOIRE_BASSE" as const, nom: "Armoire proposée", murRef: "m2", position: { mm: 300, etat: "ESTIMEE" as const }, coin: null, relation: null, referenceRef: null,
  largeur: { mm: 1200, etat: "ESTIMEE" as const }, profondeur: { mm: 600, etat: "ESTIMEE" as const }, hauteur: { mm: 900, etat: "ESTIMEE" as const }, hauteurSol: { mm: 0, etat: "ESTIMEE" as const }, note: null };

describe("Comparer — colonnes par défaut (jamais de page vide)", () => {
  it("2 variantes ou plus → les deux premières", () => expect(colonnesParDefaut([{ id: "a" }, { id: "b" }, { id: "c" }])).toEqual(["a", "b"]));
  it("une seule → pièce existante face à elle (avant / après)", () => expect(colonnesParDefaut([{ id: "a" }])).toEqual([CLE_PIECE, "a"]));
  it("aucune → la pièce seule", () => expect(colonnesParDefaut([])).toEqual([CLE_PIECE, null]));
  it("clé inconnue dans l'adresse → défaut", () => {
    expect(cleValide("disparue", [{ id: "a" }], "a")).toBe("a");
    expect(cleValide(CLE_PIECE, [], null)).toBe(CLE_PIECE);
  });
});

describe("Comparer — résumé des différences", () => {
  const A = V({ id: "a", nom: "Option A", mursRetires: ["m2"], finiArmoires: "charbon", elements: [armoire] });
  const B = V({ id: "b", nom: "Option B", partirDeZero: true });

  it("murs retirés, éléments ajoutés, masqués, finis — et ce qui diffère", () => {
    const r = Object.fromEntries(resumeDifferences(CUISINE, colonne(CUISINE, A), colonne(CUISINE, B), "cm").map((l) => [l.critere, l]));
    expect(r["Murs retirés"].gauche).toEqual(["Mur 2 — Alcôve — retour"]); // nom du mur repris s'il existe
    expect(r["Murs retirés"].droite).toEqual([]);
    expect(r["Murs retirés"].different).toBe(true);
    expect(r["Éléments ajoutés (proposés)"].gauche).toEqual(["Armoire proposée — 120 cm"]);
    expect(r["Éléments existants masqués"].gauche).toEqual([]);
    expect(r["Éléments existants masqués"].droite.every((x) => x.endsWith("(partir de zéro)"))).toBe(true);
    expect(r["Fini — armoires"].gauche).toEqual(["Gris charbon"]);
    expect(r["Fini — comptoir"].different).toBe(false);
  });

  it("pièce existante : rien de retiré ni d'ajouté, finis « existant »", () => {
    const r = resumeDifferences(CUISINE, colonne(CUISINE, null), colonne(CUISINE, A), "po");
    expect(r.find((l) => l.critere === "Fini — armoires")!.gauche).toEqual(["existant"]);
    expect(r.find((l) => l.critere === "Éléments ajoutés (proposés)")!.droite[0]).toMatch(/po$/);
  });

  it("une seule colonne → rien n'est marqué différent", () => {
    expect(resumeDifferences(CUISINE, colonne(CUISINE, null), null, "cm").some((l) => l.different)).toBe(false);
  });
});
