import { describe, expect, it } from "vitest";
import { AMBIANCES, appliquerAmbiance, consigneRendu, criteresRendu, elementsDePiece, normaliserElements, pieceRendu } from "./elements";

describe("planche de matériaux", () => {
  it("chaque pièce a des éléments aux clés uniques", () => {
    for (const p of ["CUISINE", "SALLE_DE_BAIN", "SOUS_SOL", "SALON", "SALLE_DE_LAVAGE", "AUTRE"]) {
      const cles = elementsDePiece(p).map((e) => e.cle);
      expect(new Set(cles).size).toBe(cles.length);
      expect(cles.length).toBeGreaterThan(0);
    }
  });

  it("normalise : rejette les clés inconnues, fusionne les doublons, retire les vides, garde l'ordre", () => {
    const r = normaliserElements("CUISINE", [
      { cle: "plancher", description: " chêne " },
      { cle: "inconnu", description: "x" },
      { cle: "armoires", description: "blanches", materialCode: "ARM_SHAKER" },
      { cle: "dosseret", description: "" },
      { cle: "armoires", description: "grises", materialCode: "pas valide !" },
      "n'importe quoi",
    ]);
    expect(r).toEqual([{ cle: "armoires", description: "grises" }, { cle: "plancher", description: "chêne" }]);
  });

  it("un élément vide qui suit un élément rempli le retire", () => {
    expect(normaliserElements("CUISINE", [{ cle: "comptoir", description: "quartz" }, { cle: "comptoir", description: "" }])).toEqual([]);
  });

  it("ambiance : remplit sans écraser ce qui est déjà décrit, garde le matériau relié", () => {
    const r = appliquerAmbiance("CUISINE", [{ cle: "comptoir", description: "granit noir" }, { cle: "plancher", description: "", materialCode: "VINYLE" }], "moderne");
    expect(r.find((e) => e.cle === "comptoir")?.description).toBe("granit noir");
    expect(r.find((e) => e.cle === "plancher")).toMatchObject({ materialCode: "VINYLE", description: expect.stringContaining("porcelaine") });
    expect(r).toHaveLength(elementsDePiece("CUISINE").length);
  });

  it("chaque ambiance couvre tous les éléments de cuisine et de salle de bain", () => {
    for (const a of AMBIANCES) for (const p of ["CUISINE", "SALLE_DE_BAIN"]) for (const d of elementsDePiece(p)) expect(a.descriptions[d.cle], `${a.cle}/${p}/${d.cle}`).toBeTruthy();
  });

  it("consigne de rendu : pièce, style puis éléments décrits", () => {
    const c = consigneRendu({ piece: "CUISINE", libellePiece: "Cuisine", style: "moderne", elements: [{ cle: "comptoir", description: "quartz blanc" }, { cle: "plancher", description: "" }] });
    expect(c).toBe("cuisine rénové, style moderne, comptoir : quartz blanc, photoréaliste, éclairage réaliste, haute qualité");
  });

  it("critères du rendu et pièce du formulaire", () => {
    expect(criteresRendu("SALLE_DE_BAIN", [{ cle: "vanite", description: "noyer" }, { cle: "robinetterie", description: "noir mat" }])).toBe("vanité (style et couleur) : noyer, robinetterie : noir mat");
    expect(pieceRendu("SALLE_DE_BAIN")).toBe("Salle de bain");
    expect(pieceRendu("GARAGE")).toBe("Autre");
  });
});
