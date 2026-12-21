import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, type Boite } from "./build";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { formatPourPose, lireFormat, MOTIF_PAR_TEXTURE, poseDuFini, posePermise, POSES_BOIS, POSES_CERAMIQUE } from "./materials/poses-liste";
import { decorAuto } from "./rendu/modeles";
import { stylesClient, texteChoix, verifierChoixClient } from "./scene/client";
import { appliquerOperations } from "./scene/operations";
import { choixParDefaut, completerChoix, configSceneSchema, type ConfigScene } from "./scene/schema";
import { CLES_STYLES, ROLE_DU_STYLE, STYLES, STYLES_ARMOIRES, valeurStyle } from "./scene/styles";
import { STYLES_ARMOIRES as STYLES_GEOMETRIE } from "./rendu/geometrie";

const demoStyles = (): ConfigScene => configSceneSchema.parse(appliquerOperations(demoCuisine, [
  { op: "style.offrir", style: "styleArmoires", defaut: "shaker" },
  { op: "style.offrir", style: "poseDosseret", defaut: "origine" },
  { op: "style.offrir", style: "posePlancher", defaut: "origine" },
]).scene);

describe("styles du réalisme (portes, poses)", () => {
  it("registre : valeurs, défauts et rôle touché", () => {
    expect(STYLES.styleArmoires.valeurs.map((v) => v.cle)).toEqual(["shaker", "shakerMince", "plat", "rainure", "traditionnel"]);
    expect(STYLES_GEOMETRIE).toBe(STYLES_ARMOIRES); // le rendu lit le même registre
    expect(STYLES.styleArmoires.defaut).toBe("shaker");
    expect(STYLES.poseDosseret.valeurs.map((v) => v.cle)).toEqual(["origine", ...POSES_CERAMIQUE.map((p) => p.cle)]);
    expect(STYLES.posePlancher.valeurs.map((v) => v.cle)).toEqual(["origine", "droite", "chevrons", "pointHongrie"]);
    // les poses du plancher valent pour le bois ET la céramique
    for (const v of STYLES.posePlancher.valeurs.slice(1)) {
      expect(POSES_BOIS.some((p) => p.cle === v.cle)).toBe(true);
      expect(POSES_CERAMIQUE.some((p) => p.cle === v.cle)).toBe(true);
    }
    for (const k of CLES_STYLES) expect(ROLE_DU_STYLE[k]).toBeTruthy();
    expect(valeurStyle("styleArmoires", "licorne")).toBe("shaker");
    expect(valeurStyle("poseDosseret", undefined)).toBe("origine");
  });

  it("scène : défaut, choix du client vérifié, récapitulatif", () => {
    const s = demoStyles();
    expect(choixParDefaut(s).styles).toEqual({ styleArmoires: "shaker", poseDosseret: "origine", posePlancher: "origine" });
    expect(stylesClient(s).map((x) => x.cle)).toEqual(["styleArmoires", "poseDosseret", "posePlancher"]);
    const c = verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { styleArmoires: "plat", poseDosseret: "chevrons", posePlancher: "pointHongrie" } });
    expect(c?.styles).toEqual({ styleArmoires: "plat", poseDosseret: "chevrons", posePlancher: "pointHongrie" });
    const t = texteChoix(s, CATALOGUE_PILOTE, c!);
    expect(t).toContain("Style des portes d'armoires : Plate (moderne)");
    // poses : ajoutées au fini de la surface (dosseret zellige, plancher de chêne)
    expect(t).toContain("Dosseret : Zellige blanc cassé, pose chevrons");
    expect(t).toContain("Plancher : Chêne pâle, pose point de hongrie");
    // une pose du dosseret n'est pas une pose de plancher
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { posePlancher: "vannerie" } })).toBeNull();
    expect(completerChoix(s, { styles: { styleArmoires: "gothique" } }).styles?.styleArmoires).toBe("shaker");
  });

  it("style absent = aspect d'origine ; valeur inconnue refusée à l'offre ; schéma strict", () => {
    const s = configSceneSchema.parse(demoCuisine);
    expect(completerChoix(s, { styles: { styleArmoires: "plat" } }).styles).toBeUndefined();
    expect(() => appliquerOperations(demoCuisine, [{ op: "style.offrir", style: "poseDosseret", defaut: "spirale" }])).toThrow(/valeur inconnue/);
    expect(() => configSceneSchema.parse({ ...demoCuisine, styles: { posePlancher: { defaut: "diagonale" } } })).toThrow();
  });

  it("pose non permise par le fini → pose d'origine (aucune erreur)", () => {
    expect(poseDuFini("subway", "chevrons")).toBe("chevrons");
    expect(poseDuFini("zellige", "diagonale")).toBe("diagonale");
    expect(poseDuFini("planks", "pointHongrie")).toBe("pointHongrie");
    expect(poseDuFini("planks", "diagonale")).toBeUndefined(); // bois : pas de diagonale
    expect(poseDuFini("herringWood", "vannerie")).toBeUndefined();
    expect(poseDuFini("quartz", "chevrons")).toBeUndefined(); // dalle de quartz : sans motif
    expect(poseDuFini(null, "chevrons")).toBeUndefined();
    expect(poseDuFini("subway", "origine")).toBeUndefined();
    expect(poseDuFini("subway", undefined)).toBeUndefined();
    expect(MOTIF_PAR_TEXTURE.subway.pose).toBe("demi");
  });
});

describe("poses : formats", () => {
  it("lireFormat lit « court x long », virgule ou ×, et se replie sur 3x6", () => {
    expect(lireFormat("3x6")).toEqual({ court: 3, long: 6 });
    expect(lireFormat("8 x 2,5")).toEqual({ court: 2.5, long: 8 });
    expect(lireFormat("24×24")).toEqual({ court: 24, long: 24 });
    expect(lireFormat("n'importe quoi")).toEqual({ court: 3, long: 6 });
    expect(lireFormat("0x500")).toEqual({ court: 3, long: 6 });
  });
  it("formatPourPose : chevrons en pièces courtes et allongées", () => {
    expect(formatPourPose("planks", "chevrons")).toBe("4x24");
    expect(formatPourPose("largetile", "pointHongrie")).toBe("8x24");
    expect(formatPourPose("subway", "chevrons")).toBeUndefined(); // 3 x 6 : déjà allongé
    expect(formatPourPose("planks", "droite")).toBeUndefined();
    expect(formatPourPose("quartz", "chevrons")).toBeUndefined();
  });
  it("posePermise : le bois n'a que droite, chevrons, point de Hongrie", () => {
    expect(posePermise("bois", "chevrons")).toBe("chevrons");
    expect(posePermise("bois", "diagonale")).toBe("droite");
    expect(posePermise("ceramique", "vannerie")).toBe("vannerie");
  });
});

describe("décor automatique (scène Démo)", () => {
  const s = configSceneSchema.parse(demoCuisine);
  const boites = construireBoites(s);
  const rect = (b: Boite) => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d });
  const interdits = boites.filter((b) => b.module === "evier" || b.module === "plaque" || b.module === "cuisiniere").map(rect);
  const poses = decorAuto(s, boites);

  it("remplace les tabourets, luminaires, chaises et le robinet ; pose un peu de décor", () => {
    const noms = new Set(poses.map((p) => p.nom));
    for (const n of ["tabouret", "suspension", "robinet", "bol-fruits", "planche"]) expect(noms.has(n as never)).toBe(true);
    expect(poses.find((p) => p.nom === "robinet")?.remplace).toBe("robinet");
  });

  it("rien n'est posé sur l'évier ni sur la plaque (décor)", () => {
    const decor = poses.filter((p) => !p.remplace && p.pos.z > 30);
    expect(decor.length).toBeGreaterThan(0);
    for (const p of decor) {
      for (const r of interdits) {
        const dedans = p.pos.x > r.x0 - 3 && p.pos.x < r.x1 + 3 && p.pos.y > r.y0 - 3 && p.pos.y < r.y1 + 3;
        expect(dedans, `${p.nom} sur l'évier ou la plaque`).toBe(false);
      }
    }
  });

  it("variante cuisinière : toujours rien dessus", () => {
    const c = completerChoix(s, { variantes: { cuisson: "cuisiniere" } });
    const b2 = construireBoites(s, c);
    const zone = b2.filter((b) => b.module === "cuisiniere").map(rect);
    for (const p of decorAuto(s, b2, c).filter((x) => !x.remplace && x.pos.z > 30)) {
      for (const r of zone) expect(p.pos.x > r.x0 - 3 && p.pos.x < r.x1 + 3 && p.pos.y > r.y0 - 3 && p.pos.y < r.y1 + 3).toBe(false);
    }
  });
});
