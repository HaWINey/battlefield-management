import { describe, expect, it } from "vitest";
import { alertesCampagne, type EntreeAlerteCampagne } from "./campagnes";

const base: EntreeAlerteCampagne = {
  statutTon: "actif", budgetTotal: null, depenseTotale: null,
  courant: { depense: 300, impressions: 1000, clics: 50, leads: 10 }, precedent: { depense: 300, impressions: 1000, clics: 50, leads: 10 },
  depense2Jours: 20, aDejaDepense: true,
};

describe("alertes de campagne (plan 16, phase 5)", () => {
  it("rien à signaler", () => expect(alertesCampagne(base)).toEqual([]));
  it("budget total presque épuisé puis épuisé", () => {
    expect(alertesCampagne({ ...base, budgetTotal: 1000, depenseTotale: 920 })).toEqual(["Budget total presque épuisé (92 %)"]);
    expect(alertesCampagne({ ...base, budgetTotal: 1000, depenseTotale: 1000 })).toEqual(["Budget total épuisé"]);
    expect(alertesCampagne({ ...base, budgetTotal: 1000, depenseTotale: 500 })).toEqual([]);
  });
  it("coût par lead doublé, seulement avec 3 leads de chaque côté", () => {
    expect(alertesCampagne({ ...base, courant: { ...base.courant, depense: 600 } })).toEqual(["Coût par lead doublé (30 $ → 60 $)"]);
    expect(alertesCampagne({ ...base, courant: { ...base.courant, depense: 600, leads: 2 } })).toEqual([]);
  });
  it("active sans dépense depuis 2 jours, pas pour une campagne neuve ni en pause", () => {
    expect(alertesCampagne({ ...base, depense2Jours: 0 })).toEqual(["Active, mais aucune dépense depuis 2 jours"]);
    expect(alertesCampagne({ ...base, depense2Jours: 0, aDejaDepense: false })).toEqual([]);
    expect(alertesCampagne({ ...base, depense2Jours: 0, statutTon: "pause" })).toEqual([]);
  });
});
