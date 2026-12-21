import { describe, expect, it, vi } from "vitest";

// flux.ts (planche) : seulement elementsDepuisChoix, fonction pure ; le stockage n'est pas chargé ici
vi.mock("@/lib/storage", () => ({ stockage: {}, nouvelleCle: () => "" }));
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites } from "./build";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { armoiresClient, clesArmoiresGroupees, rolesClient, texteArmoires, texteChoix, verifierChoixClient } from "./scene/client";
import { armoiresParZone, roleCouleurZone, styleArmoiresDe, zoneArmoiresDe, zonesArmoiresPresentes } from "./scene/armoires";
import { appliquerOperations } from "./scene/operations";
import { completerChoix, configSceneSchema, type ConfigScene } from "./scene/schema";
import { ROLE_DU_STYLE } from "./scene/styles";

const base = (): ConfigScene => configSceneSchema.parse(demoCuisine);
const parZone = (): ConfigScene => configSceneSchema.parse(appliquerOperations(demoCuisine, [
  { op: "fini.role", role: "armoiresIlot", catalogue: "armoires", defaut: "vert-foret" },
  { op: "style.offrir", style: "styleArmoiresHaut", defaut: "shaker" },
  { op: "style.offrir", style: "styleArmoiresBas", defaut: "plat" },
  { op: "style.offrir", style: "styleArmoiresIlot", defaut: "traditionnel" },
]).scene);

describe("armoires par zone (B2)", () => {
  it("défaut : rien ne change (l'îlot prend la couleur des bas, un seul style)", () => {
    const s = base();
    expect(armoiresParZone(s)).toBe(false);
    const boites = construireBoites(s, null);
    const ilot = boites.filter((b) => b.ilot);
    expect(ilot.length).toBeGreaterThan(0);
    expect(ilot.every((b) => b.m === "armoiresBas")).toBe(true);
    expect(armoiresClient(s, CATALOGUE_PILOTE)).toEqual([]);
    expect(texteArmoires(s, CATALOGUE_PILOTE, completerChoix(s, null))).toEqual([]);
    expect(roleCouleurZone(s, "ilot")).toBe("armoiresBas");
    // style commun d'avant : toutes les zones le suivent
    for (const z of ["haut", "bas", "ilot"] as const) {
      expect(styleArmoiresDe({ styles: { styleArmoires: "plat" } }, z)).toBe("plat");
      expect(styleArmoiresDe({}, z)).toBe("shaker");
    }
  });

  it("zones des boîtes : îlot, haut (armoires du haut, colonnes), bas", () => {
    expect(zoneArmoiresDe({ k: "caisson", ilot: true })).toBe("ilot");
    expect(zoneArmoiresDe({ k: "haut" })).toBe("haut");
    expect(zoneArmoiresDe({ k: "colonne" })).toBe("haut");
    expect(zoneArmoiresDe({ k: "caisson" })).toBe("bas");
    expect(zoneArmoiresDe({ k: "lv" })).toBe("bas");
    expect(zoneArmoiresDe({ k: "comptoir" })).toBeNull();
    expect(zonesArmoiresPresentes(base())).toEqual(["haut", "bas", "ilot"]);
  });

  it("fini armoiresIlot : l'îlot (caisson et panneaux) le prend, le reste ne bouge pas", () => {
    const s = parZone();
    const boites = construireBoites(s, null);
    expect(boites.filter((b) => b.ilot).every((b) => b.m === "armoiresIlot")).toBe(true);
    expect(boites.filter((b) => !b.ilot && b.k === "caisson").every((b) => b.m !== "armoiresIlot")).toBe(true);
    expect(roleCouleurZone(s, "ilot")).toBe("armoiresIlot");
    expect(rolesClient(s, CATALOGUE_PILOTE).find((r) => r.role === "armoiresBas")?.titre).toBe("Armoires du bas");
  });

  it("style par zone : la zone d'abord, puis le style commun", () => {
    const c = { styles: { styleArmoires: "rainure", styleArmoiresIlot: "traditionnel" } };
    expect(styleArmoiresDe(c, "ilot")).toBe("traditionnel");
    expect(styleArmoiresDe(c, "haut")).toBe("rainure");
    expect(styleArmoiresDe({ styles: { styleArmoiresBas: "inconnu" } }, "bas")).toBe("shaker");
    expect(ROLE_DU_STYLE.styleArmoiresIlot).toBe("armoiresIlot");
    expect(ROLE_DU_STYLE.styleArmoiresHaut).toBe("armoiresHaut");
  });

  it("page client groupée, texte et vérification des choix", () => {
    const s = parZone();
    const g = armoiresClient(s, CATALOGUE_PILOTE);
    expect(g.map((z) => z.zone)).toEqual(["haut", "bas", "ilot"]);
    expect(g.find((z) => z.zone === "ilot")?.couleur?.role).toBe("armoiresIlot");
    const cles = clesArmoiresGroupees(g);
    expect([...cles.styles].sort()).toEqual(["styleArmoires", "styleArmoiresBas", "styleArmoiresHaut", "styleArmoiresIlot"]);
    const choix = verifierChoixClient(s, CATALOGUE_PILOTE, { finis: { armoiresHaut: "blanc-pur", armoiresBas: "marine", armoiresIlot: "vert-foret" }, styles: { styleArmoiresBas: "plat" } });
    expect(choix).not.toBeNull();
    const t = texteChoix(s, CATALOGUE_PILOTE, choix!);
    expect(t).toContain("Armoires, îlot : Vert forêt, portes traditionnelles");
    expect(t).toContain("Armoires, bas : Marine, portes plates");
    expect(t).toContain("Armoires, haut : Blanc pur, portes shaker");
    expect(t.some((l) => l.startsWith("Style des portes"))).toBe(false);
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { styleArmoiresIlot: "inconnu" } })).toBeNull();
  });

  it("îlot qui suit le bas mais avec son propre style : pas de couleur en double", () => {
    const s = configSceneSchema.parse(appliquerOperations(demoCuisine, [{ op: "style.offrir", style: "styleArmoiresIlot", defaut: "plat" }]).scene);
    const ilot = armoiresClient(s, CATALOGUE_PILOTE).find((z) => z.zone === "ilot")!;
    expect(ilot.couleur).toBeNull();
    expect(ilot.roleCouleur).toBe("armoiresBas");
    expect(ilot.style?.cle).toBe("styleArmoiresIlot");
    expect(texteArmoires(s, CATALOGUE_PILOTE, completerChoix(s, null)).find((z) => z.zone === "ilot")?.texte).toBe("Noir, portes plates");
  });
});

describe("planche de matériaux : armoires par zone", () => {
  it("une étiquette par zone (couleur et portes)", async () => {
    const { elementsDepuisChoix } = await import("./serveur/flux");
    const s = parZone();
    const choix = completerChoix(s, { finis: { armoiresHaut: "blanc-pur", armoiresBas: "marine" } });
    const el = elementsDepuisChoix(s, CATALOGUE_PILOTE as never, choix, "CUISINE");
    expect(el.find((e) => e.cle === "armoires")?.description).toBe("haut : Blanc pur, portes shaker ; bas : Marine, portes plates ; îlot : Vert forêt, portes traditionnelles");
    // sans réglage par zone : comme avant
    const b = base();
    const d = elementsDepuisChoix(b, CATALOGUE_PILOTE as never, completerChoix(b, null), "CUISINE").find((e) => e.cle === "armoires")?.description;
    expect(d).toMatch(/^haut : .+ ; bas et îlot : .+$/);
  });
});
