/** Gros plan sur un détail (porte, poignée, évier, dosseret…) : cadrage proche et devant l'objet (rendu/gros-plan.ts). */
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, modulesActifs } from "./build";
import { cadrageDetail, detailDe } from "./rendu/gros-plan";
import { appliquerOperations } from "./scene/operations";
import { completerChoix, configSceneSchema, type ConfigScene } from "./scene/schema";

const scene = (): ConfigScene => configSceneSchema.parse(appliquerOperations(demoCuisine, [
  { op: "style.offrir", style: "styleLuminaires", defaut: "cloche" },
]).scene);
function cadrer(q: { style?: string; role?: string }) {
  const s = scene();
  const c = completerChoix(s, null);
  const boites = construireBoites(s, c);
  const types = new Map(modulesActifs(s, c).map((a) => [a.module.id ?? "", a.module.type as string]));
  const d = detailDe(q);
  return { d, cadrage: d ? cadrageDetail(boites, d, types, 0.5) : null, boites };
}

describe("gros plan sur un détail", () => {
  it("chaque style de détail a son gros plan ; les choix d'ensemble gardent le cadrage large", () => {
    expect(detailDe({ style: "styleArmoiresHaut" })).toBe("porteHaut");
    expect(detailDe({ style: "styleArmoiresBas" })).toBe("porteBas");
    expect(detailDe({ style: "styleArmoiresIlot" })).toBe("porteIlot");
    expect(detailDe({ style: "formePoignees" })).toBe("poignee");
    expect(detailDe({ role: "poignees" })).toBe("poignee");
    expect(detailDe({ style: "typeEvier" })).toBe("evier");
    expect(detailDe({ style: "styleRobinet" })).toBe("evier");
    expect(detailDe({ style: "poseDosseret" })).toBe("dosseret");
    expect(detailDe({ style: "finiCarreauDosseret" })).toBe("dosseret");
    expect(detailDe({ style: "formatPlancher" })).toBe("plancher");
    expect(detailDe({ style: "couronne" })).toBe("couronne");
    expect(detailDe({ style: "styleLuminaires" })).toBe("luminaire");
    expect(detailDe({ style: "finiTabourets" })).toBe("tabouret");
    expect(detailDe({ role: "armoiresBas" })).toBe("porteBas");
    expect(detailDe({ role: "murs" })).toBeNull();
    expect(detailDe({ style: "finitionPeinture", role: "murs" })).toBeNull();
    expect(detailDe(null)).toBeNull();
  });

  it("porte du bas : de près (2-3 pi), devant une vraie armoire du bas", () => {
    const { cadrage, boites } = cadrer({ style: "styleArmoiresBas" });
    expect(cadrage).not.toBeNull();
    expect(cadrage!.distance).toBeGreaterThanOrEqual(24);
    expect(cadrage!.distance).toBeLessThanOrEqual(80);
    const [x, y] = cadrage!.cible;
    // devant la façade (1 po en avant) d'une vraie armoire du bas
    expect(boites.some((b) => b.k === "caisson" && !b.ilot && x >= b.x - 3 && x <= b.x + b.w + 3 && y >= b.y - 3 && y <= b.y + b.d + 3)).toBe(true);
  });

  it("poignée : encore plus près, en haut de la porte", () => {
    const porte = cadrer({ style: "styleArmoiresBas" }).cadrage!;
    const poignee = cadrer({ style: "formePoignees" }).cadrage!;
    expect(poignee.distance).toBeLessThan(porte.distance);
    expect(poignee.cible[2]).toBeGreaterThan(porte.cible[2]);
  });

  it("porte du haut : à hauteur des armoires du haut, vue d'un peu plus bas", () => {
    const c = cadrer({ style: "styleArmoiresHaut" }).cadrage;
    if (!c) return; // variante sans armoires du haut
    expect(c.cible[2]).toBeGreaterThan(54);
    expect(c.phi).toBeGreaterThan(1.57);
  });

  it("évier, dosseret, luminaire, îlot : un gros plan quand l'objet est dans la scène", () => {
    for (const q of [{ style: "typeEvier" }, { style: "poseDosseret" }, { style: "styleLuminaires" }, { style: "styleArmoiresIlot" }]) {
      const { cadrage } = cadrer(q);
      expect(cadrage, JSON.stringify(q)).not.toBeNull();
      expect(cadrage!.distance).toBeLessThanOrEqual(80);
    }
  });

  it("rien de tel dans la scène : pas de gros plan (cadrage large habituel)", () => {
    expect(cadrageDetail([], "porteBas", new Map(), 0)).toBeNull();
    expect(cadrageDetail([], "evier", new Map(), 0)).toBeNull();
  });
});

describe("gros plan dégagé", () => {
  it("un meuble entre la caméra et la porte (îlot) : on regarde de plus haut ou de plus près", () => {
    const porte = { k: "caisson", x: 0, y: 0, z: 4, w: 30, d: 24, h: 30, m: "armoiresBas", face: "y+" } as never;
    const ilot = { k: "caisson", x: -40, y: 50, z: 0, w: 110, d: 40, h: 40, m: "armoiresBas", ilot: true, face: "y-" } as never;
    const sans = cadrageDetail([porte], "porteBas", new Map(), 0)!;
    const avec = cadrageDetail([porte, ilot], "porteBas", new Map(), 0)!;
    expect(avec.phi < sans.phi || avec.distance < sans.distance).toBe(true);
  });
});

describe("gros plan centré dans la partie visible", () => {
  const porte = { k: "caisson", x: 0, y: 0, z: 0, w: 30, d: 24, h: 34.5, m: "armoiresBas", face: "y+" } as never;
  it("poignée : la façade du tiroir au centre, tout entière (pas entre deux portes)", () => {
    const c = cadrageDetail([porte], "poignee", new Map(), 0)!;
    // caisson de 30 po = 2 portes, 2 tiroirs : le centre d'UN tiroir (7,5 po), pas le joint entre les deux (15 po)
    expect(c.cible[0]).toBeCloseTo(7.5, 0);
    expect(c.cible[2]).toBeGreaterThan(28);
    expect(c.distance).toBeGreaterThanOrEqual(18);
    expect(c.distance).toBeLessThanOrEqual(40);
  });
  it("tiroir du cellulaire : l'objet est au centre de la zone libre (au-dessus du tiroir)", () => {
    const c = cadrageDetail([porte], "porteBas", new Map(), 0, { aspect: 0.6, libre: 0.5 })!;
    const sp = Math.sin(c.phi);
    const P = [c.cible[0] + c.distance * sp * Math.sin(c.theta), c.cible[1] + c.distance * sp * Math.cos(c.theta), c.cible[2] + c.distance * Math.cos(c.phi)];
    const f = [c.cible[0] - P[0], c.cible[1] - P[1], c.cible[2] - P[2]].map((v) => v / c.distance);
    const u = [-Math.cos(c.phi) * Math.sin(c.theta), -Math.cos(c.phi) * Math.cos(c.theta), Math.sin(c.phi)];
    const O = [15, 24, (4 + 34.375) / 2]; // centre de la façade
    const v = [O[0] - P[0], O[1] - P[1], O[2] - P[2]];
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const yEcran = dot(v, u) / dot(v, f) / Math.tan(Math.PI / 8); // -1 bas, +1 haut
    expect(yEcran).toBeCloseTo(0.5, 1); // milieu de la moitié haute
  });
});

describe("gros plan : nombre de tabourets / de suspensions (QA 2026-12-05)", () => {
  it("toute la rangée, vue du côté des tabourets (pas un seul siège, pas collé à l'îlot)", () => {
    expect(detailDe({ style: "nombreTabourets" })).toBe("rangeeTabourets");
    expect(detailDe({ style: "nombreLuminaires" })).toBe("rangeeLuminaires");
    const { cadrage, boites } = cadrer({ style: "nombreTabourets" });
    expect(cadrage).not.toBeNull();
    expect(cadrage!.distance).toBeGreaterThanOrEqual(60);
    // Démo : tabourets au sud de l'îlot (y plus grand) → caméra du côté sud (cos θ > 0)
    expect(Math.cos(cadrage!.theta)).toBeGreaterThan(0.5);
    expect(boites.length).toBeGreaterThan(0);
    expect(cadrer({ style: "nombreLuminaires" }).cadrage).not.toBeNull();
  });
});

describe("gros plan sur un gadget (robinet de remplissage)", () => {
  it("vise le robinet au mur derrière la cuisson, vu de face, depuis la pièce", async () => {
    const base = (await import("./fixtures/cuisine-l-ilot-carrousel.json")).default;
    const s = configSceneSchema.parse(appliquerOperations(base, [{ op: "style.offrir", style: "potFiller", defaut: "oui" }]).scene);
    const c = completerChoix(s, null);
    const boites = construireBoites(s, c);
    const types = new Map(modulesActifs(s, c).map((a) => [a.module.id ?? "", a.module.type as string]));
    expect(detailDe({ style: "potFiller" })).toBe("gadget:potFiller");
    const pot = boites.find((b) => b.gadget?.genre === "potFiller")!;
    expect(pot).toBeTruthy();
    const cad = cadrageDetail(boites, "gadget:potFiller", types, 0.25)!;
    expect(cad).not.toBeNull();
    // la cible est au robinet (pas ailleurs dans la pièce)
    const [px, py] = [pot.x + pot.w / 2, pot.y + pot.d / 2];
    expect(Math.hypot(cad.cible[0] - px, cad.cible[1] - py)).toBeLessThan(30);
    // la caméra est dans la pièce (0..234 × 0..176), devant le mur
    const sp = Math.sin(cad.phi);
    const cam = [cad.cible[0] + cad.distance * sp * Math.sin(cad.theta), cad.cible[1] + cad.distance * sp * Math.cos(cad.theta)];
    expect(cam[0]).toBeGreaterThan(0); expect(cam[0]).toBeLessThan(234);
    expect(cam[1]).toBeGreaterThan(0); expect(cam[1]).toBeLessThan(176);
  });

  it("pas encore choisi : vise la cuisinière, là où il irait", async () => {
    const base = (await import("./fixtures/cuisine-l-ilot-carrousel.json")).default;
    const s = configSceneSchema.parse(appliquerOperations(base, [{ op: "style.offrir", style: "potFiller", defaut: "non" }]).scene);
    const c = completerChoix(s, null);
    const boites = construireBoites(s, c);
    const types = new Map(modulesActifs(s, c).map((a) => [a.module.id ?? "", a.module.type as string]));
    expect(cadrageDetail(boites, "gadget:potFiller", types, 0.25)).not.toBeNull();
  });
});
