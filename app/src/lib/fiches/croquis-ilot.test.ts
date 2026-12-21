import { describe, expect, it } from "vitest";
import {
  coinsPlan, coordDepuisDistance, correspondance, dansContour, distanceAuMur, DIMENSIONS_ILOT, encombrement, mursAxes, mursDeReference, nouvelIlot,
} from "./croquis-ilot";
import { validerFiche } from "./validation";
import { quantitesDepuisReleve } from "../estimate/releve";
import type { FicheSaisie, MurSaisie } from "./types";

const mur = (ref: string, direction: MurSaisie["direction"], mm: number): MurSaisie => ({ ref, direction, longueur: { mm, etat: "CONFIRMEE" }, nom: null, note: null });
// Cuisine 4 m × 3 m : mur 1 au nord (vers l'est), mur 2 à l'est, mur 3 au sud, mur 4 à l'ouest.
const cuisine = (): FicheSaisie => ({
  nom: "Cuisine", type: "CUISINE", hauteurPlafond: { mm: 2440, etat: "CONFIRMEE" },
  murs: [mur("m1", "E", 4000), mur("m2", "S", 3000), mur("m3", "O", 4000), mur("m4", "N", 3000)], elements: [],
} as unknown as FicheSaisie);

describe("îlot existant — placement par deux distances aux murs", () => {
  it("nouvel îlot : centré sur le point touché, dimensions courantes ESTIMÉES, nommé « existant »", () => {
    const e = nouvelIlot("i1", { x: 2000, y: 1500 });
    expect(e).toMatchObject({ type: "ILOT", murRef: null, nom: "Îlot existant", rotation: 0 });
    expect(e.largeur).toEqual({ mm: DIMENSIONS_ILOT.largeur, etat: "ESTIMEE" });
    expect(e.x).toEqual({ mm: Math.round(2000 - DIMENSIONS_ILOT.largeur / 2), etat: "ESTIMEE" });
    expect(e.y!.etat).toBe("ESTIMEE");
  });

  it("murs de référence : le mur ouest (x) et le mur nord (y) quand l'îlot est près du coin nord-ouest", () => {
    const f = cuisine();
    const e = { ...nouvelIlot("i1", { x: 1500, y: 1200 }) };
    const r = mursDeReference(e, mursAxes(f));
    expect(r.X?.ref).toBe("m4");
    expect(r.Y?.ref).toBe("m1");
  });

  it("distance tapée → x / y, et retour : la distance relue est celle tapée (mur ouest et mur SUD)", () => {
    const f = cuisine();
    const murs = mursAxes(f);
    let e = nouvelIlot("i1", { x: 2000, y: 1500 });
    const ouest = murs.find((m) => m.ref === "m4")!, sud = murs.find((m) => m.ref === "m3")!;
    e = { ...e, x: { mm: coordDepuisDistance(e, ouest, 1067), etat: "CONFIRMEE" } };
    e = { ...e, y: { mm: coordDepuisDistance(e, sud, 1219), etat: "CONFIRMEE" } };
    expect(e.x!.mm).toBe(1067);
    expect(e.y!.mm).toBe(3000 - 1219 - DIMENSIONS_ILOT.profondeur);
    expect(distanceAuMur(e, ouest)).toBe(1067);
    expect(distanceAuMur(e, sud)).toBe(1219);
  });

  it("réouverture (origine) : murs ouest et nord proposés, même si un autre mur est plus proche", () => {
    const f = cuisine();
    // îlot près du coin SUD-EST : à la pose, ce sont les murs est et sud ; à la réouverture, ouest et nord
    const e = nouvelIlot("i1", { x: 3000, y: 2400 });
    expect(mursDeReference(e, mursAxes(f)).X?.ref).toBe("m2");
    const r = mursDeReference(e, mursAxes(f), true);
    expect([r.X?.ref, r.Y?.ref]).toEqual(["m4", "m1"]);
  });

  it("rotation de 90° : la largeur passe le long de y", () => {
    const e = { ...nouvelIlot("i1", { x: 2000, y: 1500 }), rotation: 90 as const };
    expect(encombrement(e)).toEqual({ lx: DIMENSIONS_ILOT.profondeur, ly: DIMENSIONS_ILOT.largeur });
  });

  it("la fiche avec l'îlot reste VALIDE (élément libre, x ET y, aucun mur)", () => {
    const f = { ...cuisine(), elements: [nouvelIlot("i1", { x: 2000, y: 1500 })] };
    expect(validerFiche(f).erreurs).toEqual([]);
  });

  it("correspondance plan ↔ dessin par morceaux (L, dessin pas à l'échelle) : aller-retour exact", () => {
    // L : mur 1 de 4000 vers l'est, 2 de 2000 au sud, 3 de 1500 à l'ouest, 4 de 1500 au sud, 5 de 2500 à l'ouest, 6 de 3500 au nord
    const f = { ...cuisine(), murs: [mur("a", "E", 4000), mur("b", "S", 2000), mur("c", "O", 1500), mur("d", "S", 1500), mur("e", "O", 2500), mur("f", "N", 3500)] } as FicheSaisie;
    const plan = coinsPlan(f);
    const dessin = [{ x: 150, y: 160 }, { x: 840, y: 160 }, { x: 840, y: 460 }, { x: 455, y: 460 }, { x: 455, y: 850 }, { x: 150, y: 850 }];
    const c = correspondance(plan, dessin);
    plan.forEach((p, i) => { const d = c.versDessin(p); expect(d.x).toBeCloseTo(dessin[i].x); expect(d.y).toBeCloseTo(dessin[i].y); });
    const p = { x: 1234, y: 987 };
    const r = c.versPlan(c.versDessin(p));
    expect(r.x).toBeCloseTo(p.x); expect(r.y).toBeCloseTo(p.y);
    expect(dansContour({ x: 300, y: 300 }, dessin)).toBe(true);
    expect(dansContour({ x: 700, y: 700 }, dessin)).toBe(false); // dans l'encoche du L
  });
});

describe("îlot existant — estimation", () => {
  it("aucune quantité « à installer » ; le comptoir reste calculé comme avant (l'îlot compte comme un comptoir, comme toujours)", () => {
    const f = { ...cuisine(), elements: [nouvelIlot("i1", { x: 2000, y: 1500 })] };
    const r = quantitesDepuisReleve(f);
    expect(Object.keys(r.quantites).some((k) => /install|caisson|vanit/i.test(k))).toBe(false);
    // comptoir : largeur 1829 × profondeur 914 (estimées)
    expect(r.quantites.longueurComptoir).toEqual({ valeur: 6, unite: "pi lin.", etat: "ESTIMEE" });
  });
});
