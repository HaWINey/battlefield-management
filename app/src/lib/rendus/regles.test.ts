import { describe, expect, it } from "vitest";
import { bornerIds, consigneRetouche, consigneRetoucheSeule, dimensionsReduites, idsAvecFinal, nomRenomme, ordreAvecFinal, pagesAVoir, reordonner } from "./regles";

describe("rendu final en premier", () => {
  it("idsAvecFinal : le final passe en tête, ajouté s'il manquait, sans doublon", () => {
    expect(idsAvecFinal(["a", "b", "c"], "c")).toEqual(["c", "a", "b"]);
    expect(idsAvecFinal(["a", "b"], "z")).toEqual(["z", "a", "b"]);
    expect(idsAvecFinal(["a", "b", "a"], null)).toEqual(["a", "b"]);
    expect(idsAvecFinal([], "z")).toEqual(["z"]);
  });
  it("idsAvecFinal : borné (4 au plus dans le PDF), le final n'est jamais coupé", () => {
    expect(idsAvecFinal(["a", "b", "c", "d"], "z", 4)).toEqual(["z", "a", "b", "c"]);
    expect(idsAvecFinal(["a", "b", "c", "d", "e"], "e", 4)).toEqual(["e", "a", "b", "c"]);
  });
  it("ordreAvecFinal : finaux d'abord, ordre relatif gardé des deux côtés", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
    expect(ordreAvecFinal(items, "c").map((x) => x.id)).toEqual(["c", "a", "b", "d"]);
    expect(ordreAvecFinal(items, new Set(["d", "b"])).map((x) => x.id)).toEqual(["b", "d", "a", "c"]);
    expect(ordreAvecFinal(items, null).map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
    expect(ordreAvecFinal(items, ["inconnu"]).map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("réordonner une liste existante", () => {
  it("permutation acceptée, absents gardés à la fin", () => {
    expect(reordonner(["a", "b", "c"], ["c", "a", "b"])).toEqual(["c", "a", "b"]);
    expect(reordonner(["a", "b", "c"], ["c"])).toEqual(["c", "a", "b"]);
    expect(reordonner(["a", "b"], ["b", "b"])).toEqual(["b", "a"]);
  });
  it("id étranger refusé", () => {
    expect(reordonner(["a", "b"], ["a", "x"])).toBeNull();
  });
});

describe("lectures en image", () => {
  it("bornerIds : 4 au plus, sans vide ni doublon", () => {
    expect(bornerIds(["a", " a ", "", "b", "c", "d", "e"])).toEqual(["a", "b", "c", "d"]);
    expect(bornerIds("x")).toEqual(["x"]);
    expect(bornerIds(null)).toEqual([]);
  });
  it("pagesAVoir : pages valides demandées, sinon les premières, 4 au plus", () => {
    expect(pagesAVoir([2, 9, 2, "3"], 5)).toEqual([2, 3]);
    expect(pagesAVoir(undefined, 7)).toEqual([1, 2, 3, 4]);
    expect(pagesAVoir([0, 99], 2)).toEqual([1, 2]);
    expect(pagesAVoir(3, 5)).toEqual([3]);
  });
  it("dimensionsReduites : côté long 1024 au plus, jamais agrandi", () => {
    expect(dimensionsReduites(4032, 3024)).toEqual({ largeur: 1024, hauteur: 768 });
    expect(dimensionsReduites(800, 600)).toEqual({ largeur: 800, hauteur: 600 });
    expect(dimensionsReduites(0, 10)).toEqual({ largeur: 0, hauteur: 0 });
  });
});

describe("noms et consignes", () => {
  it("nomRenomme garde l'extension et nettoie", () => {
    expect(nomRenomme("Rendu Cuisine — 01/12/2026.jpg", "Rendu Cuisine claire")).toBe("Rendu Cuisine claire.jpg");
    expect(nomRenomme("x.png", "Final.png")).toBe("Final.png");
    expect(nomRenomme("x.jpg", "a/b\\c")).toBe("a b c.jpg");
    expect(nomRenomme("x.jpg", "   ")).toBeNull();
  });
  it("consignes de retouche : le changement y figure", () => {
    expect(consigneRetouche("armoires foncées")).toContain("Applique UNIQUEMENT ce changement à la version actuelle : armoires foncées.");
    expect(consigneRetoucheSeule("plancher en chêne")).toContain("plancher en chêne");
  });
});
