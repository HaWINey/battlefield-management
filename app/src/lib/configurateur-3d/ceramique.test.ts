import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, type Boite } from "./build";
import { bandesDosseret } from "./build/modules";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { detailsCeramique, FORMATS_CARREAU, messageCombinaison, motifResolu, posesDuFormat } from "./materials/ceramique";
import { detailsSurface, stylesClient, texteChoix, verifierChoixClient } from "./scene/client";
import { appliquerOperations } from "./scene/operations";
import { choixParDefaut, completerChoix, configSceneSchema, type ConfigScene } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { CLES_STYLES, ROLE_DU_STYLE, STYLES } from "./scene/styles";

const CERAMIQUE = ["formatDosseret", "jointDosseret", "largeurJointDosseret", "hauteurDosseret", "formatPlancher", "jointPlancher", "largeurJointPlancher"] as const;

const offrir = (defauts: Record<string, string> = {}): ConfigScene => configSceneSchema.parse(appliquerOperations(demoCuisine, [
  { op: "style.offrir", style: "poseDosseret", defaut: "origine" },
  { op: "style.offrir", style: "posePlancher", defaut: "origine" },
  ...CERAMIQUE.map((k) => ({ op: "style.offrir" as const, style: k, defaut: defauts[k] ?? STYLES[k].defaut })),
]).scene);

const dosseret = (bs: Boite[]) => bs.filter((b) => b.m === "dosseret" && b.module === "dosseret-evier");
const resume = (bs: Boite[]) => bs.map((b) => [b.x, b.y, b.z, b.w, b.d, b.h].map((n) => Math.round(n * 100) / 100).join(","));

describe("céramique : registre", () => {
  it("nouveaux styles, défauts = rendu d'origine, rôle touché", () => {
    for (const k of CERAMIQUE) {
      expect(CLES_STYLES).toContain(k);
      expect(["dosseret", "plancher"]).toContain(ROLE_DU_STYLE[k]);
    }
    expect(STYLES.formatDosseret.valeurs.map((v) => v.cle)).toEqual(["origine", ...FORMATS_CARREAU.map((f) => f.cle)]);
    expect(STYLES.formatDosseret.valeurs.map((v) => v.cle)).toEqual(expect.arrayContaining(["2x8", "3x6", "3x12", "4x4", "4x12", "8x8", "12x24", "24x48", "hexagone", "arabesque", "ecaille", "penny"]));
    expect(STYLES.jointDosseret.valeurs.map((v) => v.cle)).toEqual(["assorti", "blanc", "grisPale", "grisFonce", "noir"]);
    expect(STYLES.largeurJointDosseret.valeurs.map((v) => v.cle)).toEqual(["origine", "1_16", "1_8", "3_16"]);
    expect(STYLES.hauteurDosseret.valeurs.map((v) => v.cle)).toEqual(["origine", "bande", "standard", "armoires", "hotte", "plafond"]);
    expect(STYLES.jointDosseret.defaut).toBe("assorti");
  });

  it("format × pose (C2)", () => {
    expect(posesDuFormat("2x8")).toContain("chevrons");
    expect(posesDuFormat("4x4")).not.toContain("chevrons");
    expect(posesDuFormat("4x4")).toContain("diagonale");
    expect(posesDuFormat("hexagone")).toEqual([]);
    expect(messageCombinaison("2x8", "chevrons")).toBeNull();
    expect(messageCombinaison("4x4", "pointHongrie")).toMatch(/carreau allongé/);
    expect(messageCombinaison("penny", "demi")).toMatch(/sa propre pose/);
    expect(messageCombinaison("penny", "origine")).toBeNull();
  });
});

describe("céramique : motif effectif", () => {
  it("tout à l'origine = motif d'origine (aucun champ)", () => {
    for (const tex of ["zellige", "subway", "herring", "square", "largetile", "planks", "herringWood"]) {
      expect(motifResolu(tex, { format: "origine", pose: "origine", joint: "assorti", largeurJoint: "origine" })).toEqual({});
      expect(motifResolu(tex, {})).toEqual({});
    }
  });
  it("format choisi : pose du carreau gardée si permise, sinon droite ; forme = pose propre", () => {
    expect(motifResolu("subway", { format: "3x12" })).toEqual({ format: "3x12", pose: "demi" });
    expect(motifResolu("zellige", { format: "3x12", pose: "verticale" })).toEqual({ format: "3x12", pose: "verticale" });
    expect(motifResolu("zellige", { format: "2x8", pose: "chevrons" })).toEqual({ format: "2x8", pose: "chevrons" });
    expect(motifResolu("herring", { format: "4x4" })).toEqual({ format: "4x4", pose: "droite" }); // point de Hongrie impossible
    expect(motifResolu("subway", { format: "8x8", pose: "chevrons" })).toEqual({ format: "8x8", pose: "droite" });
    expect(motifResolu("subway", { format: "hexagone", pose: "chevrons" })).toEqual({ forme: "hexagone" });
  });
  it("joint : couleur et largeur ; rien pour du bois ni une dalle de quartz", () => {
    expect(motifResolu("subway", { joint: "noir", largeurJoint: "1_16" })).toEqual({ joint: "#262625", largeurJoint: 0.0625 });
    expect(motifResolu("planks", { format: "3x12", joint: "noir", pose: "chevrons" })).toEqual({ pose: "chevrons", format: "4x24" });
    expect(motifResolu("quartz", { format: "3x12", joint: "noir" })).toEqual({});
  });
  it("description lisible (valeurs effectives)", () => {
    expect(detailsCeramique("zellige", { format: "3x12", pose: "verticale", joint: "grisPale", largeurJoint: "1_16" })).toEqual(["3x12", "pose verticale empilée", "joint gris pâle 1/16 po"]);
    expect(detailsCeramique("herring", { format: "4x4", pose: "origine" })).toEqual(["4x4", "pose droite (alignée)"]);
    expect(detailsCeramique("subway", { format: "hexagone", joint: "blanc" })).toEqual(["hexagone 3 po", "joint blanc"]);
    expect(detailsCeramique("subway", { format: "origine", pose: "origine", joint: "assorti", largeurJoint: "origine" })).toEqual([]);
    expect(detailsCeramique("quartz", { format: "3x12" })).toEqual([]);
  });
});

describe("céramique : scène, client, planche", () => {
  it("scène d'avant (aucun style) : rien d'offert, boîtes identiques", () => {
    const s = configSceneSchema.parse(demoCuisine);
    expect(stylesClient(s)).toEqual([]);
    expect(completerChoix(s, { styles: { hauteurDosseret: "plafond", formatDosseret: "2x8" } }).styles).toBeUndefined();
    expect(resume(construireBoites(s, { styles: { hauteurDosseret: "bande" } }))).toEqual(resume(construireBoites(s)));
  });

  it("offerts au défaut : mêmes boîtes et même récapitulatif qu'avant", () => {
    const s = offrir(), avant = configSceneSchema.parse(demoCuisine);
    expect(resume(construireBoites(s, choixParDefaut(s)))).toEqual(resume(construireBoites(avant)));
    expect(texteChoix(s, CATALOGUE_PILOTE, choixParDefaut(s))).toContain("Dosseret : Zellige blanc cassé");
    expect(texteChoix(s, CATALOGUE_PILOTE, choixParDefaut(s)).some((l) => /joint|Format/.test(l))).toBe(false);
  });

  it("choix du client : vérifiés, récapitulatif et planche de matériaux", () => {
    const s = offrir();
    const c = verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { formatDosseret: "3x12", poseDosseret: "verticale", jointDosseret: "grisPale", largeurJointDosseret: "1_16", hauteurDosseret: "plafond" } });
    expect(c).not.toBeNull();
    const t = texteChoix(s, CATALOGUE_PILOTE, c!);
    expect(t).toContain("Dosseret : Zellige blanc cassé, 3x12, pose verticale empilée, joint gris pâle 1/16 po, jusqu'au plafond");
    expect(t.some((l) => l.startsWith("Format du carreau"))).toBe(false); // plié dans la ligne du dosseret
    // planche de matériaux (serveur/flux.ts elementsDepuisChoix) : mêmes détails
    expect(detailsSurface(s, CATALOGUE_PILOTE, c!, "dosseret").texte).toEqual(["3x12", "pose verticale empilée", "joint gris pâle 1/16 po", "jusqu'au plafond"]);
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { jointDosseret: "rose" } })).toBeNull();
    // plancher de bois : format et joint ne s'appliquent pas (rien dans le texte)
    const p = verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { formatPlancher: "12x24", jointPlancher: "noir" } });
    expect(texteChoix(s, CATALOGUE_PILOTE, p!)).toContain("Plancher : Chêne pâle");
    const ceram = verifierChoixClient(s, CATALOGUE_PILOTE, { finis: { plancher: "ceramique-blanche" }, styles: { formatPlancher: "12x24", posePlancher: "chevrons", jointPlancher: "grisFonce", largeurJointPlancher: "3_16" } });
    expect(texteChoix(s, CATALOGUE_PILOTE, ceram!)).toContain("Plancher : Céramique blanche, 12x24, pose chevrons, joint gris foncé 3/16 po");
  });

  it("défaut impossible refusé (offre et validation)", () => {
    expect(() => appliquerOperations(demoCuisine, [
      { op: "style.offrir", style: "formatDosseret", defaut: "4x4" },
      { op: "style.offrir", style: "poseDosseret", defaut: "chevrons" },
    ])).toThrow(/carreau allongé/);
    expect(() => appliquerOperations(demoCuisine, [
      { op: "style.offrir", style: "poseDosseret", defaut: "demi" },
      { op: "style.offrir", style: "formatDosseret", defaut: "hexagone" },
    ])).toThrow(/sa propre pose/);
    const r = validerScene({ ...demoCuisine, styles: { formatPlancher: { defaut: "8x8" }, posePlancher: { defaut: "pointHongrie" } } });
    expect(r.ok).toBe(false);
    expect(r.erreurs.join(" ")).toMatch(/Céramique du plancher/);
    expect(validerScene({ ...demoCuisine, styles: { formatDosseret: { defaut: "2x8" }, poseDosseret: { defaut: "chevrons" } } }).erreurs.filter((e) => /Céramique/.test(e))).toEqual([]);
  });
});

describe("céramique : hauteur du dosseret (C5)", () => {
  const s = offrir();
  const avec = (h: string, variantes: Record<string, string> = {}) => dosseret(construireBoites(s, completerChoix(s, { variantes, styles: { hauteurDosseret: h } })));
  const haut = (bs: Boite[]) => Math.max(...bs.map((b) => b.z + b.h));

  it("bande, standard, plafond ; défaut = la hauteur du module (jusqu'au plafond chez Démo)", () => {
    expect(haut(avec("origine"))).toBe(96);
    expect(haut(avec("bande"))).toBe(40);
    expect(haut(avec("standard"))).toBe(54);
    expect(haut(avec("plafond"))).toBe(96);
    for (const b of avec("bande")) expect(b.z).toBe(36);
  });

  it("jusqu'au plafond : découpé autour de la fenêtre (rien dans l'ouverture)", () => {
    // fenêtre du mur m-evier : de 123 à 171 po, allège 40, hauteur 44 ; le dosseret part de x = 71
    for (const b of avec("plafond")) {
      const dansX = b.x < 171 - 0.01 && b.x + b.w > 123 + 0.01, dansZ = b.z < 84 - 0.01 && b.z + b.h > 40 + 0.01;
      expect(dansX && dansZ).toBe(false);
    }
  });

  it("pleine hauteur derrière la hotte ; jusqu'aux armoires", () => {
    const h = avec("hotte");
    // hotte de 74 à 104 po : une bande jusqu'au plafond, le reste à 54 po
    expect(h.some((b) => b.x <= 74.01 && b.x + b.w >= 103.99 && b.z + b.h === 96)).toBe(true);
    expect(h.filter((b) => b.x + b.w <= 74.01 || b.x >= 103.99).every((b) => b.z + b.h <= 54)).toBe(true);
    expect(bandesDosseret("armoires", 100, 36, 96, [{ s0: 0, s1: 40, z: 56, hotte: false }])).toEqual([{ a0: 0, a1: 100, b0: 36, b1: 56 }]);
    expect(bandesDosseret("armoires", 100, 36, 96, [])).toEqual([{ a0: 0, a1: 100, b0: 36, b1: 54 }]);
  });

  it("céramique murale d'une salle de bain (z = 0) : la hauteur choisie ne s'applique pas", () => {
    const sdb = configSceneSchema.parse(appliquerOperations(demoCuisine, [
      { op: "style.offrir", style: "hauteurDosseret", defaut: "bande" },
      { op: "element.ajouter", element: { type: "dosseret", id: "mur-sdb", mur: "m-sdb-gauche", de: 10, a: 60, z: 0 } },
    ]).scene);
    const bs = construireBoites(sdb, choixParDefaut(sdb)).filter((b) => b.module === "mur-sdb");
    expect(Math.max(...bs.map((b) => b.z + b.h))).toBe(96);
  });
});
