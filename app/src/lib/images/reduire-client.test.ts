import { describe, expect, it } from "vitest";
import { COTE_PHOTO_TERRAIN, dimensionsReduites } from "./reduire-client";

describe("dimensionsReduites", () => {
  it("photo du terrain : côté le plus long à 2048 px, portrait comme paysage", () => {
    expect(dimensionsReduites(4032, 3024, { coteMax: COTE_PHOTO_TERRAIN })).toEqual({ largeur: 2048, hauteur: 1536 });
    expect(dimensionsReduites(3024, 4032, { coteMax: COTE_PHOTO_TERRAIN })).toEqual({ largeur: 1536, hauteur: 2048 });
  });
  it("galerie : largeur au plus (comportement d'origine)", () => {
    expect(dimensionsReduites(3200, 4000, { largeurMax: 1600 })).toEqual({ largeur: 1600, hauteur: 2000 });
  });
  it("jamais agrandie, jamais nulle", () => {
    expect(dimensionsReduites(800, 600, { coteMax: 2048 })).toEqual({ largeur: 800, hauteur: 600 });
    expect(dimensionsReduites(0, 0, { coteMax: 2048 })).toEqual({ largeur: 1, hauteur: 1 });
  });
});
