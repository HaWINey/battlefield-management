import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { devisParSpecialite } from "./devis-specialites";
import { choixParDefaut, configSceneSchema } from "./scene/schema";
import { sectionsTerrain, TITRES_SECTIONS } from "./terrain";

describe("vue terrain (I2) : spécifications par spécialité", () => {
  it("sections non vides, dans l'ordre du chantier, sans prix", () => {
    const scene = configSceneSchema.parse(demoCuisine);
    const choix = choixParDefaut(scene);
    const s = sectionsTerrain(devisParSpecialite(scene, choix, CATALOGUE_PILOTE, calculerMetre(scene, choix, CATALOGUE_PILOTE)));
    expect(s.length).toBeGreaterThan(2);
    expect(s[0].cle).toBe("armoires");
    expect(s.every((x) => x.titre === TITRES_SECTIONS[x.cle] && x.lignes.length > 0)).toBe(true);
    expect(s.flatMap((x) => x.lignes).join("\n")).not.toMatch(/\$/);
  });
  it("rien de la 3D : aucune section", () => {
    expect(sectionsTerrain({ ceramique: [] })).toEqual([]);
  });
});
