/**
 * Salle de bain (C7) : douche en céramique, porte, niches, banc, drain, bain, vanité-meuble, miroir, luminaire,
 * toilette, accessoires ; règles, métré, devis, menu du client, rétrocompatibilité.
 */
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, modulesActifs, type Boite } from "./build";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { devisParSpecialite } from "./devis-specialites";
import { GABARITS_INTEGRES, gabaritIntegre } from "./gabarits";
import { stylesClient, texteChoix, verifierChoixClient } from "./scene/client";
import { contenuMenu, menuClient, sectionDuFlash } from "./scene/menu-client";
import { corrigerChoix, problemesParDefaut, raisonInterdit, valeursInterdites } from "./scene/regles";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "./scene/schema";
import { estSalleDeBain } from "./scene/salle-de-bain";
import { CLES_STYLES, groupeStyle, ROLE_DU_STYLE } from "./scene/styles";
import { validerScene } from "./scene/valider";

const DEMO = configSceneSchema.parse(demoCuisine);
const bainDouche = () => gabaritIntegre("sdb-bain-douche")!;
const sansSeuil = () => gabaritIntegre("sdb-douche-sans-seuil")!;
const boites = (s: ConfigScene, c?: Partial<Choix>) => construireBoites(s, c ?? null);
const de = (bs: Boite[], module: string) => bs.filter((b) => b.module === module);
const choix = (s: ConfigScene, styles: Record<string, string>, variantes?: Record<string, string>): Choix => completerChoix(s, { styles, ...(variantes ? { variantes } : {}) });

describe("salle de bain : registre", () => {
  it("chaque style de salle de bain a un groupe et un rôle de cadrage", () => {
    const sdb = CLES_STYLES.filter((k) => groupeStyle(k)?.groupe === "sdb");
    expect(sdb.length).toBeGreaterThanOrEqual(14);
    for (const k of CLES_STYLES) expect(ROLE_DU_STYLE[k]).toBeTruthy();
  });
});

describe("gabarits de salle de bain", () => {
  for (const g of GABARITS_INTEGRES.filter((x) => x.piece === "salle de bain")) {
    it(`${g.id} : valide, sans problème par défaut, toutes les combinaisons construites`, () => {
      const s = g.scene();
      const v = validerScene(s, {});
      expect(v.erreurs ?? []).toEqual([]);
      expect(problemesParDefaut(s).filter((p) => p.niveau === "erreur")).toEqual([]);
      expect(estSalleDeBain(s)).toBe(true);
      expect(() => boites(s, { variantes: { "bain-douche": "bain" } })).not.toThrow();
    });
  }
});

describe("douche", () => {
  it("murs carrelés pleine hauteur sur trois côtés, muret là où la pièce n'a pas de mur", () => {
    const s = bainDouche();
    const bs = de(boites(s), "douche");
    const cer = bs.filter((b) => b.m === "ceramiqueDouche");
    expect(Math.max(...cer.map((b) => b.z + b.h))).toBe(96);
    // côté droit (x = 60) : pas de mur dans la pièce → muret peint
    expect(bs.some((b) => b.m === "murs" && b.x >= 59.9 && b.w <= 3.6 && b.h === 96)).toBe(true);
    // fond et gauche contre les murs de la pièce : pas de muret
    expect(bs.filter((b) => b.m === "murs").length).toBe(1);
    expect(bs.some((b) => b.m === "plancherDouche")).toBe(true);
  });

  it("seuil, drain central ; sans seuil + drain linéaire", () => {
    const s = bainDouche();
    const avec = de(boites(s), "douche");
    expect(avec.some((b) => b.m === "ceramiqueDouche" && Math.abs(b.h - 4.5) < 0.01)).toBe(true);
    const drainC = avec.find((b) => b.m === "metalChrome" && b.h < 0.1)!;
    expect(drainC.w).toBeCloseTo(4);
    const sans = de(boites(s, { styles: { entreeDouche: "sansSeuil", drainDouche: "lineaire" } }), "douche");
    expect(sans.some((b) => b.m === "ceramiqueDouche" && Math.abs(b.h - 4.5) < 0.01)).toBe(false);
    const drainL = sans.find((b) => b.m === "metalChrome" && b.h < 0.1)!;
    expect(drainL.w).toBeGreaterThan(40);
  });

  it("niches : fond carrelé de 4 po découpé, une ou deux, hauteur, carrelage contrasté", () => {
    const s = bainDouche();
    const aucune = de(boites(s, { styles: { nicheDouche: "aucune" } }), "douche");
    const une = de(boites(s), "douche");
    const deux = de(boites(s, { styles: { nicheDouche: "deux", hauteurNiche: "36", carrelageNiche: "contraste" } }), "douche");
    const fond = (bs: Boite[]) => bs.filter((b) => b.m === "ceramiqueDouche" && b.y < 0.1 && b.d >= 3.9);
    expect(fond(aucune)).toHaveLength(0);
    expect(fond(une).length).toBeGreaterThan(1);
    // contrastée : fond de niche et liteaux en plancher de douche, bas à 36 po
    const niche = deux.filter((b) => b.m === "plancherDouche" && b.z > 30);
    expect(niche.length).toBe(10);
    expect(Math.min(...niche.map((b) => b.z))).toBe(36);
  });

  it("banc encastré, flottant, coin ; portes", () => {
    const s = sansSeuil();
    for (const banc of ["encastre", "flottant", "coin"]) {
      const bs = de(boites(s, { styles: { bancDouche: banc } }), "douche");
      expect(bs.some((b) => b.m === "ceramiqueDouche" && Math.abs(b.z + b.h - 18) < 0.01)).toBe(true);
    }
    const verres = (porte: string) => de(boites(s, { styles: { porteDouche: porte } }), "douche").filter((b) => b.m === "verrePorte").length;
    expect(verres("battante")).toBe(2);
    expect(verres("coulissante")).toBe(2);
    expect(verres("vitreFixe")).toBe(1);
    expect(verres("sansPorte")).toBe(0);
  });

  it("fini de la robinetterie : matériau du drain, du pommeau, du robinet de la vanité", () => {
    const bs = boites(bainDouche(), { styles: { finiRobinetterie: "laiton" } });
    expect(bs.some((b) => b.module === "douche" && b.m === "metalLaiton")).toBe(true);
    expect(bs.some((b) => b.module === "vanite" && b.m === "metalLaiton")).toBe(true);
    expect(bs.some((b) => b.m === "metalChrome")).toBe(false);
  });
});

describe("bain", () => {
  it("encastré : murets et murs carrelés au-dessus ; autoportant : ovale, aucun carrelage", () => {
    const s = bainDouche();
    const enc = de(boites(s, { variantes: { "bain-douche": "bain" } }), "bain");
    expect(enc.some((b) => b.m === "ceramiqueDouche" && b.z === 20)).toBe(true);
    const auto = de(boites(s, { variantes: { "bain-douche": "bain" }, styles: { styleBain: "autoportant" } }), "bain");
    expect(auto.some((b) => b.m === "ceramiqueDouche")).toBe(false);
    expect(auto.filter((b) => b.forme === "cylindre" && b.m === "blanc")).toHaveLength(2);
  });
});

describe("vanité, miroir, luminaire, toilette, accessoires", () => {
  it("vanité-meuble : caisson aux couleurs des armoires, deux vasques en double, largeur choisie centrée", () => {
    const s = bainDouche();
    const v = de(boites(s), "vanite");
    const caisson = v.find((b) => b.k === "caisson")!;
    expect(caisson.m).toBe("armoiresBas");
    expect(caisson.w).toBe(60);
    expect(v.filter((b) => b.m === "ceramique" && b.forme === "cylindre")).toHaveLength(2);
    const simple48 = de(boites(s, { styles: { typeVanite: "simple", largeurVanite: "48" } }), "vanite");
    const c48 = simple48.find((b) => b.k === "caisson")!;
    expect(c48.w).toBe(48);
    expect(c48.x + c48.w / 2).toBeCloseTo(caisson.x + caisson.w / 2);
    expect(simple48.filter((b) => b.m === "ceramique" && b.forme === "cylindre")).toHaveLength(1);
  });

  it("miroirs (rectangulaire, rond, armoire) et luminaires (barre, appliques, globes)", () => {
    const s = bainDouche();
    const v = (st: Record<string, string>) => de(boites(s, { styles: st }), "vanite");
    expect(v({ miroirVanite: "rectangulaire" }).filter((b) => b.m === "miroir")).toHaveLength(1);
    expect(v({ miroirVanite: "rond" }).filter((b) => b.m === "miroir" && b.forme === "cylindre" && b.axe === "y")).toHaveLength(2);
    expect(v({ miroirVanite: "armoire" }).filter((b) => b.m === "miroir")).toHaveLength(2);
    expect(v({ luminaireVanite: "appliques" }).filter((b) => b.lampe)).toHaveLength(2);
    expect(v({ luminaireVanite: "appliques", miroirVanite: "rond" }).filter((b) => b.lampe)).toHaveLength(3);
    expect(v({ luminaireVanite: "globes" }).filter((b) => b.lampe)).toHaveLength(4);
    expect(v({ luminaireVanite: "barre" }).filter((b) => b.lampe)).toHaveLength(1);
  });

  it("toilette suspendue (sans pied) ; accessoires", () => {
    const s = bainDouche();
    const std = de(boites(s), "toilette"), susp = de(boites(s, { styles: { typeToilette: "suspendue" } }), "toilette");
    expect(std.some((b) => b.m === "blanc" && b.z === 0)).toBe(true);
    expect(susp.some((b) => b.m === "blanc" && b.z === 0)).toBe(false);
    expect(de(boites(s, { styles: { accessoiresSdb: "aucun" } }), "accessoires")).toHaveLength(0);
    expect(de(boites(s, { styles: { accessoiresSdb: "barreCrochets" } }), "accessoires").length).toBeGreaterThan(5);
  });
});

describe("règles", () => {
  it("sans seuil ↔ drain linéaire", () => {
    const s = bainDouche();
    const i = valeursInterdites(s, choix(s, { drainDouche: "central" }));
    expect(raisonInterdit(i, "style", "entreeDouche", "sansSeuil")).toBeTruthy();
    const j = valeursInterdites(s, choix(s, { entreeDouche: "sansSeuil", drainDouche: "lineaire" }));
    expect(raisonInterdit(j, "style", "drainDouche", "central")).toBeTruthy();
    expect(raisonInterdit(j, "style", "drainDouche", "lineaireEntree")).toBeNull();
    // choix reçu impossible : corrigé
    const { choix: c } = corrigerChoix(s, { styles: { entreeDouche: "sansSeuil", drainDouche: "central" } });
    expect(c.styles?.drainDouche === "central" && c.styles?.entreeDouche === "sansSeuil").toBe(false);
  });

  it("vanité double ≥ 60 po ; largeur qui n'entre pas le long du mur", () => {
    const s = bainDouche();
    const i = valeursInterdites(s, choix(s, { typeVanite: "double" }));
    expect(raisonInterdit(i, "style", "largeurVanite", "48")).toMatch(/60 po/);
    expect(raisonInterdit(i, "style", "largeurVanite", "60")).toBeNull();
    expect(raisonInterdit(i, "style", "largeurVanite", "72")).toMatch(/place/);
    const j = valeursInterdites(s, choix(s, { typeVanite: "simple", largeurVanite: "36" }));
    expect(raisonInterdit(j, "style", "typeVanite", "double")).toBeTruthy();
  });

  it("grand carreau au plancher de douche ↔ drain linéaire ; banc et walk-in selon la taille", () => {
    const s = bainDouche();
    const i = valeursInterdites(s, choix(s, { drainDouche: "central" }));
    expect(raisonInterdit(i, "style", "formatPlancherDouche", "12x24")).toBeTruthy();
    expect(raisonInterdit(i, "style", "formatPlancherDouche", "hexagone")).toBeNull();
    // douche 60 x 36 : banc encastré permis, walk-in permis (limite)
    expect(raisonInterdit(i, "style", "bancDouche", "encastre")).toBeNull();
    expect(raisonInterdit(i, "style", "porteDouche", "sansPorte")).toBeNull();
  });
});

describe("métré et devis", () => {
  it("pi² de murs de douche, pi² de plancher de douche, pi lin. de bordure ; plancher de la pièce sans la douche", () => {
    const s = bainDouche();
    const m = calculerMetre(s, null, CATALOGUE_PILOTE);
    const l = (cle: string) => m.lignes.find((x) => x.cle === cle)!;
    // fond 60 x 95,4 + côtés 2 x 35,5 x 95,4 (fond de 4 po avec la niche) + niche + seuil
    expect(l("douche-murs").quantiteNette).toBeGreaterThan(80);
    expect(l("douche-murs").quantiteNette).toBeLessThan(95);
    expect(l("douche-plancher").quantiteNette).toBeCloseTo((60 * 36 - 60 * 4) / 144, 1);
    expect(l("douche-bordure").unite).toBe("pi lin.");
    expect(l("douche-bordure").quantiteNette).toBeGreaterThan(15);
    expect(l("plancher").quantiteNette).toBeLessThan((108 * 96 - 60 * 36) / 144 + 0.1);
    expect(l("vanite-vasques").quantiteNette).toBe(2);
    expect(m.caissons.some((c) => c.type === "Vanité")).toBe(true);
    // fini du carreau dans les détails
    expect(l("douche-murs").fini?.details.join(" ")).toMatch(/3x12.*joint gris pâle.*fini lustré/);
  });

  it("devis : carreleur, plombier, électricien", () => {
    const s = sansSeuil();
    const c = completerChoix(s, null);
    const m = calculerMetre(s, c, CATALOGUE_PILOTE);
    const d = devisParSpecialite(s, c, CATALOGUE_PILOTE, m);
    expect(d.ceramique?.join("\n")).toMatch(/murs de douche/);
    expect(d.ceramique?.join("\n")).toMatch(/Plancher de douche.*sans seuil.*linéaire/);
    expect(d.plomberie?.join("\n")).toMatch(/Douche.*mitigeur/);
    expect(d.plomberie?.join("\n")).toMatch(/Vanité double.*2 vasques/);
    expect(d.plomberie?.join("\n")).toMatch(/Toilette suspendue/);
    expect(d.electricite?.join("\n")).toMatch(/appliques/);
  });
});

describe("menu du client", () => {
  it("sections propres à la salle de bain, dans l'ordre ; options de douche cachées quand le bain est choisi", () => {
    const s = bainDouche();
    const ids = menuClient(s, CATALOGUE_PILOTE, completerChoix(s, null)).map((x) => x.id);
    expect(ids.slice(0, 6)).toEqual(["disposition", "douche", "ceramiqueDouche", "vanite", "accessoires", "mursPlancher"]);
    expect(ids).not.toContain("armoires");
    expect(ids).not.toContain("plancher");
    const bain = menuClient(s, CATALOGUE_PILOTE, completerChoix(s, { variantes: { "bain-douche": "bain" } })).map((x) => x.id);
    expect(bain).toContain("bain");
    expect(bain).not.toContain("douche");
    const c = contenuMenu(s, CATALOGUE_PILOTE, completerChoix(s, null));
    expect(c.roles.vanite).toEqual(expect.arrayContaining(["armoiresBas", "comptoir"]));
    expect(c.styles.vanite).toEqual(expect.arrayContaining(["styleArmoires", "typeVanite", "miroirVanite"]));
    expect(sectionDuFlash("role:armoiresBas", true)).toBe("vanite");
    expect(sectionDuFlash("role:ceramiqueDouche", true)).toBe("ceramiqueDouche");
    expect(sectionDuFlash("role:armoiresBas")).toBe("armoires");
  });

  it("choix du client vérifiés ; récapitulatif", () => {
    const s = sansSeuil();
    const recu = { styles: { bancDouche: "encastre", nicheDouche: "deux", miroirVanite: "armoire" }, finis: { plancherDouche: "zellige-noir" } };
    const c = verifierChoixClient(s, CATALOGUE_PILOTE, recu)!;
    expect(c.styles?.bancDouche).toBe("encastre");
    const t = texteChoix(s, CATALOGUE_PILOTE, c).join("\n");
    expect(t).toMatch(/Plancher de douche : Zellige noir/);
    expect(t).toMatch(/Banc de douche : Banc encastré/);
  });
});

describe("rétrocompatibilité", () => {
  it("cuisine Démo : aucune option de salle de bain, boîtes identiques", () => {
    expect(estSalleDeBain(DEMO)).toBe(false);
    expect(stylesClient(DEMO).some((x) => groupeStyle(x.cle)?.groupe === "sdb")).toBe(false);
    expect(boites(DEMO, { styles: { typeToilette: "suspendue", miroirVanite: "rond" } })).toEqual(boites(DEMO));
    expect(menuClient(DEMO, CATALOGUE_PILOTE, completerChoix(DEMO, null)).some((x) => ["douche", "vanite", "mursPlancher"].includes(x.id))).toBe(false);
  });

  it("ancienne scène de salle de bain (bloc vanité, toilette) : dessin d'origine", () => {
    const vieille = configSceneSchema.parse({
      version: 1, unite: "po", plafond: 96, pieces: [{ id: "p", nom: "Salle de bain", polygone: [[0, 0], [96, 0], [96, 72], [0, 72]] }],
      murs: [{ id: "m", de: [0, 0], a: [96, 0] }], zones: [], finis: {}, vues: [], client: { titre: "SDB" },
      elementsFixes: [{ type: "toilette", id: "t", mur: "m", de: 64, a: 84 }, { type: "vanite", id: "v", mur: "m", de: 10, a: 46 }],
    });
    const bs = boites(vieille);
    expect(de(bs, "t")).toHaveLength(2);
    expect(de(bs, "v")).toHaveLength(2);
    expect(estSalleDeBain(vieille)).toBe(false);
    expect(modulesActifs(vieille, completerChoix(vieille, null))).toHaveLength(2);
  });
});
