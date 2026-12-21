import { describe, expect, it } from "vitest";
import { lireMesuresControle, lireOptionsCoupe, lireOptionsQuantites, OptionInvalide } from "./options";

describe("lecture stricte des options", () => {
  it("quantités : valeurs gardées, bornes refusées", () => {
    const o = lireOptionsQuantites({
      peinture: { couches: 3 },
      gypse: { formatsPi: [8, 12], plafond: true },
      ceramiquePlancher: { carreau: { largeurMm: 300, longueurMm: 600 }, pose: "DECALEE", piCarresParBoite: "15,5" },
      ceramiqueMur: { carreau: { largeurMm: 75, longueurMm: 150 }, zones: [{ murRef: "m1", hautMm: 1200 }] },
      demolition: { amenagement: true },
    });
    expect(o.peinture).toEqual({ couches: 3 });
    expect(o.gypse).toEqual({ formatsPi: [8, 12], plafond: true });
    expect(o.ceramiquePlancher).toMatchObject({ carreau: { largeurMm: 300, longueurMm: 600 }, pose: "DECALEE", piCarresParBoite: 15.5 });
    expect(o.ceramiqueMur!.zones).toEqual([{ murRef: "m1", hautMm: 1200 }]);
    expect(lireOptionsQuantites(undefined)).toEqual({});
    expect(() => lireOptionsQuantites({ peinture: { couches: 9 } })).toThrow(OptionInvalide);
    expect(() => lireOptionsQuantites({ ceramiquePlancher: { carreau: {} } })).toThrow(/dimensions du carreau/);
    expect(() => lireOptionsQuantites({ ceramiquePlancher: { carreau: { largeurMm: 300, longueurMm: 300 }, pose: "CHEVRONS" } })).toThrow(OptionInvalide);
    expect(() => lireOptionsQuantites({ ceramiqueMur: { carreau: { largeurMm: 300, longueurMm: 300 }, zones: [] } })).toThrow(OptionInvalide);
  });

  it("liste de coupe : longueurs en pi converties, pièces en plus validées", () => {
    const o = lireOptionsCoupe({ stocksPi: [8, 16], traitMm: 3, piecesEnPlus: [{ libelle: "Comptoir", longueurMm: 2400, jointPermis: false }] });
    expect(o.stocksMm).toEqual([2438, 4877]);
    expect(o.inclure).toEqual(["plinthes", "cadrages"]);
    expect(o.piecesEnPlus).toEqual([{ libelle: "Comptoir", longueurMm: 2400, jointPermis: false }]);
    expect(() => lireOptionsCoupe({ stocksPi: [] })).toThrow(OptionInvalide);
    expect(() => lireOptionsCoupe({ piecesEnPlus: [{ libelle: "", longueurMm: 10 }] })).toThrow(OptionInvalide);
    expect(() => lireOptionsCoupe({ inclure: ["comptoirs"] })).toThrow(OptionInvalide);
  });

  it("mesures de contrôle", () => {
    expect(lireMesuresControle([{ cible: "mur:m1", mm: 4000.4 }])).toEqual([{ cible: "mur:m1", mm: 4000 }]);
    expect(() => lireMesuresControle([{ cible: "mur m1", mm: 1 }])).toThrow(OptionInvalide);
    expect(() => lireMesuresControle([{ cible: "plafond" }])).toThrow(OptionInvalide);
    expect(() => lireMesuresControle("x")).toThrow(OptionInvalide);
  });
});
