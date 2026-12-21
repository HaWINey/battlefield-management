import { describe, expect, it } from "vitest";
import cuisineCarrousel from "../fixtures/cuisine-l-ilot-carrousel.json";
import demoCuisine from "../fixtures/demo-cuisine.json";
import { construireBoites } from ".";
import { gabaritIntegre } from "../gabarits";
import { completerChoix, configSceneSchema, type ConfigScene } from "../scene/schema";

const boites = (s: unknown) => { const sc = configSceneSchema.parse(s) as ConfigScene; return construireBoites(sc, completerChoix(sc, null)); };
const scenes: [string, unknown][] = [["cuisine-carrousel", cuisineCarrousel], ["demo-cuisine", demoCuisine], ["L", gabaritIntegre("cuisine-l-ilot")], ["U", gabaritIntegre("cuisine-u")]];

describe("remplissages et débord du comptoir près d'un coin (QA 2026-12-05)", () => {
  it.each(scenes)("%s : aucune pièce de remplissage ne monte au-dessus des caissons du bas (comptoir exclu)", (_n, s) => {
    const bs = boites(s);
    const dessusBas = Math.max(...bs.filter((b) => b.k === "caisson" && !b.ilot && b.z < 1).map((b) => b.z + b.h));
    for (const b of bs.filter((x) => /remplissage/.test(x.module ?? "") && x.k !== "comptoir")) expect(b.z + b.h).toBeLessThanOrEqual(dessusBas + 0.01);
  });

  it("Cuisine en L avec carrousel : le débord du remplissage est au ras du débord de la jambe du carrousel (plus de petit cube qui dépasse)", () => {
    const bs = boites(cuisineCarrousel);
    // front des comptoirs le long du mur de la cuisinière (face x-) : jambe du coin et remplissage au même x
    const front = (mod: string) => Math.min(...bs.filter((b) => b.module === mod && b.k === "comptoir" && b.y > 27).map((b) => b.x));
    expect(front("coin-bas-remplissage")).toBeCloseTo(front("coin-bas"), 2);
    // la jambe du coin le long du mur de la cuisinière a bien son débord
    expect(bs.some((b) => b.module === "coin-bas" && b.k === "comptoir" && b.debordComptoir && b.y >= 26 && b.x < 208)).toBe(true);
  });
});
