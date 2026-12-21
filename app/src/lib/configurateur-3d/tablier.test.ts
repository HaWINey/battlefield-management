import { describe, expect, it } from "vitest";
import { construireBoites } from "./build";
import { configSceneSchema, completerChoix, type ConfigScene, type Module } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { valeursInterdites } from "./scene/regles";

/** Mur du haut (0,0)→(200,0) : armoire d'évier de 46 po (152-198), évier de 34 po (158-192). */
function scene(evier: string, robinet: string, extra: Module[] = []): ConfigScene {
  return configSceneSchema.parse({
    version: 1, unite: "po", plafond: 96,
    pieces: [{ id: "p", nom: "Cuisine", polygone: [[0, 0], [234, 0], [234, 150], [0, 150]] }],
    murs: [{ id: "A", de: [0, 0], a: [234, 0] }, { id: "B", de: [234, 0], a: [234, 150] }, { id: "C", de: [234, 150], a: [0, 150] }, { id: "D", de: [0, 150], a: [0, 0] }],
    elementsFixes: [{ type: "armoireBas", id: "bas-evier", mur: "A", de: 152, a: 198 }, { type: "evier", id: "evier", mur: "A", de: 158, a: 192 }, ...extra],
    zones: [],
    finis: { armoiresBas: { catalogue: "armoires", defaut: "blanc-pur" }, comptoir: { catalogue: "comptoirs", defaut: "quartz-blanc-pur" }, poignees: { catalogue: "quincaillerie", defaut: "noir-mat" } },
    styles: { typeEvier: { defaut: evier }, styleRobinet: { defaut: robinet } },
    vues: [], client: { titre: "Essai" },
  });
}

describe("évier à tablier", () => {
  it("dans une armoire de 46 po : permis ; montants pleins de chaque côté, au ras des portes ; aucun trou", () => {
    const s = scene("tablier", "commercial");
    expect(valeursInterdites(s, completerChoix(s, null)).some((i) => i.cle === "typeEvier" && i.valeur === "tablier")).toBe(false);
    const bs = construireBoites(s, null);
    const cuve = bs.filter((b) => b.module === "evier" && b.m === "inox");
    const x0 = Math.min(...cuve.map((b) => b.x)), x1 = Math.max(...cuve.map((b) => b.x + b.w));
    const montants = bs.filter((b) => b.module === "bas-evier" && b.k === "boite" && b.y > 26 && b.z >= 25);
    // à gauche et à droite de la façade du tablier, jusqu'au dessous du comptoir
    expect(montants.some((m) => m.x <= 152.01 && Math.abs(m.x + m.w - x0) < 0.1)).toBe(true);
    expect(montants.some((m) => Math.abs(m.x - x1) < 0.1 && m.x + m.w >= 197.99)).toBe(true);
    for (const m of montants) expect(m.z + m.h).toBeCloseTo(34.5);
    expect(validerScene(s).erreurs).toEqual([]);
  });

  it("le comptoir (et son débord) s'arrête aux côtés de la cuve : rien devant ni dans la cuve", () => {
    const bs = construireBoites(scene("tablier", "colDeCygne"), null);
    const cuve = bs.filter((b) => b.module === "evier" && b.m === "inox");
    const x0 = Math.min(...cuve.map((b) => b.x)), x1 = Math.max(...cuve.map((b) => b.x + b.w));
    const dedans = bs.filter((b) => b.k === "comptoir" && b.x < x1 - 0.1 && b.x + b.w > x0 + 0.1 && b.y + b.d > 3.1);
    expect(dedans).toEqual([]);
  });

  it("trop étroit (moins de 33 po) : grisé ; double : 30 po au moins", () => {
    const s = configSceneSchema.parse({ ...scene("simple", "colDeCygne"), elementsFixes: [{ type: "armoireBas", id: "bas-evier", mur: "A", de: 152, a: 182 }, { type: "evier", id: "evier", mur: "A", de: 152, a: 182 }] });
    const i = valeursInterdites(s, completerChoix(s, null));
    expect(i.some((x) => x.cle === "typeEvier" && x.valeur === "tablier")).toBe(true);
    expect(i.some((x) => x.cle === "typeEvier" && x.valeur === "double")).toBe(false);
  });

  it("robinet commercial : grisé sous une armoire du haut trop basse, permis sous une fenêtre", () => {
    const sous = scene("tablier", "colDeCygne", [{ type: "armoireHaut", id: "h", mur: "A", de: 152, a: 198 } as Module]);
    expect(valeursInterdites(sous, completerChoix(sous, null)).some((x) => x.cle === "styleRobinet" && x.valeur === "commercial")).toBe(true);
    const libre = scene("tablier", "colDeCygne");
    expect(valeursInterdites(libre, completerChoix(libre, null)).some((x) => x.cle === "styleRobinet")).toBe(false);
  });
});
