import { describe, expect, it } from "vitest";
import { analyserEtage, preparerPiece, type PieceMaison } from "./assemblage";
import { bilanAvantApres, bilanAvantApresEtage, styleDansVue, vueSaisie } from "./avant-apres";
import { nm, ok, porte, rectangle } from "./fixtures.test-utils";
import type { ElementEtendu } from "./commun";
import type { FicheSaisie } from "../types";

describe("vues avant / après / superposé", () => {
  it("style de chaque statut selon la vue", () => {
    expect(styleDansVue("EXISTANT", "avant")).toBe("existant");
    expect(styleDansVue(undefined, "apres")).toBe("existant");
    expect(styleDansVue("A_DEMOLIR", "avant")).toBe("demolir");
    expect(styleDansVue("A_DEMOLIR", "apres")).toBeNull();
    expect(styleDansVue("A_CONSTRUIRE", "avant")).toBeNull();
    expect(styleDansVue("A_CONSTRUIRE", "apres")).toBe("construire");
    expect(styleDansVue("A_DEMOLIR", "superpose")).toBe("demolir");
    expect(styleDansVue("A_CONSTRUIRE", "superpose")).toBe("construire");
  });

  it("un élément suit son mur ; une ouverture à percer n'existe qu'après", () => {
    const percer: ElementEtendu = { ...porte("p2", "m3", 500), statut: "A_CONSTRUIRE" };
    const s = rectangle("A", 3000, 4000, { m2: { statut: "A_DEMOLIR" }, m4: { statut: "A_CONSTRUIRE" } }, [porte("p1", "m2", 1000), percer, porte("p3", "m4", 200)]);
    const avant = vueSaisie(s, "avant");
    expect(avant.murs.get("m2")).toBe("demolir");
    expect(avant.murs.get("m4")).toBeNull();
    expect(avant.elements.get("p1")).toBe("demolir");
    expect(avant.elements.get("p2")).toBeNull();
    expect(avant.elements.get("p3")).toBeNull();
    const apres = vueSaisie(s, "apres");
    expect(apres.murs.get("m2")).toBeNull();
    expect(apres.elements.get("p1")).toBeNull();
    expect(apres.elements.get("p2")).toBe("construire");
    expect(apres.elements.get("p3")).toBe("construire");
  });
});

describe("bilan d'une pièce", () => {
  it("pieds linéaires démolis et construits, ouvertures créées, fermées et retirées avec le mur", () => {
    const boucher: ElementEtendu = { ...porte("p2", "m1", 500), statut: "A_DEMOLIR" };
    const s = rectangle("A", 3048, 4000, { m1: {}, m2: { statut: "A_DEMOLIR" }, m3: { statut: "A_CONSTRUIRE" } }, [porte("p1", "m2", 1000), boucher, porte("p3", "m3", 100)]);
    const b = bilanAvantApres(s);
    expect(b.demoliMm).toBe(4000);
    expect(b.construitMm).toBe(3048);
    expect(b.demoliPiLin).toBe(13.1);
    expect(b.construitPiLin).toBe(10);
    expect(b.murs.map((m) => m.statut)).toEqual(["A_DEMOLIR", "A_CONSTRUIRE"]);
    expect(b.ouverturesRetireesAvecMur.map((o) => o.ref)).toEqual(["p1"]);
    expect(b.ouverturesFermees.map((o) => o.ref)).toEqual(["p2"]);
    expect(b.ouverturesCreees.map((o) => o.ref)).toEqual(["p3"]);
  });

  it("mur pas mesuré : compté à part, jamais inventé ; limite ouverte ignorée", () => {
    const s = rectangle("A", 3000, 4000, { m1: { statut: "A_DEMOLIR", longueur: nm }, m2: { statut: "A_DEMOLIR", genre: "OUVERT" } });
    const b = bilanAvantApres(s);
    expect(b.demoliMm).toBe(0);
    expect(b.longueursInconnues).toBe(1);
    expect(b.murs).toHaveLength(1);
  });

  it("mur courbe : longueur de l'arc", () => {
    const s = rectangle("A", 3000, 4000, { m1: { statut: "A_CONSTRUIRE", flecheMm: 300 } });
    expect(bilanAvantApres(s).construitMm).toBeGreaterThan(3000);
  });
});

describe("bilan d'un étage", () => {
  const piece = (id: string, saisie: FicheSaisie, x: number): PieceMaison => ({ id, ficheId: id, nom: saisie.nom, type: saisie.type, etageId: "e1", placement: { xMm: x, yMm: 0, rotationDeg: 0, miroir: false }, locale: preparerPiece(saisie) });

  it("un mur commun à démolir n'est compté qu'une fois, une porte vue des deux côtés aussi", () => {
    const a = rectangle("Cuisine", 3000, 4000, { m2: { statut: "A_DEMOLIR" } }, [{ ...porte("pa", "m2", 1000) } as ElementEtendu]);
    const b = rectangle("Salon", 2000, 4000, { m4: { statut: "A_DEMOLIR" } }, [porte("pb", "m4", 2190)]);
    const analyse = analyserEtage([piece("a", a, 0), piece("b", b, 3114)]);
    const total = bilanAvantApresEtage([{ pieceId: "a", saisie: a }, { pieceId: "b", saisie: b }], analyse.communs, analyse.paires);
    expect(total.parPiece[0].bilan.demoliMm + total.parPiece[1].bilan.demoliMm).toBe(8000);
    expect(total.demoliMm).toBe(4000);
    expect(total.doublonsRetiresMm).toBe(4000);
    expect(total.ouverturesRetireesAvecMur.map((o) => o.ref)).toEqual(["pa"]);
  });

  it("statuts différents des deux côtés : rien n'est retiré", () => {
    const a = rectangle("Cuisine", 3000, 4000, { m2: { statut: "A_DEMOLIR" } });
    const b = rectangle("Salon", 2000, 4000, { m4: { longueur: ok(4000) } });
    const analyse = analyserEtage([piece("a", a, 0), piece("b", b, 3114)]);
    expect(bilanAvantApresEtage([{ pieceId: "a", saisie: a }, { pieceId: "b", saisie: b }], analyse.communs).demoliMm).toBe(4000);
  });
});
