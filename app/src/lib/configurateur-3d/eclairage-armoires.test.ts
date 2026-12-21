/**
 * Éclairage sous et dans les armoires (lot 3, L1 à L6 ; scene/eclairage-armoires.ts) : registre, défauts = rendu
 * d'avant, règles, page client, métré, devis de l'électricien, récapitulatif et planche.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/storage", () => ({ stockage: {}, nouvelleCle: () => "" }));
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, type Boite } from "./build";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { devisParSpecialite } from "./devis-specialites";
import { GABARITS_INTEGRES } from "./gabarits";
import { mobilierClient, texteChoix } from "./scene/client";
import {
  allumeLaLumiere, CLES_ECLAIRAGE_ARMOIRES, comptoirSous, COULEURS_DEL, eclairageArmoires, lignesDevisElectricien, positionsRondelles, quantitesEclairage,
  suitesCorniche, suitesPlinthe, suitesSousHauts, texteEclairageArmoires,
} from "./scene/eclairage-armoires";
import { appliquerOperations } from "./scene/operations";
import { corrigerChoix, problemesChoix, valeursInterdites } from "./scene/regles";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "./scene/schema";
import { groupeStyle, ROLE_DU_STYLE, STYLES } from "./scene/styles";
import { menuClient } from "./scene/menu-client";

const BASE = configSceneSchema.parse(demoCuisine);
const VARIANTES = { "dessus-comptoir": "armoires", "mur-frigo": "Bvitre" };
const DEFAUTS = { lumiereSousHauts: "ruban", temperatureDel: "3000", lumiereCorniche: "non", lumierePlinthe: "non", lumiereInterieur: "non", interrupteurDel: "mural" } as const;

/**
 * Démo avec l'éclairage des armoires offert ; `hauts` : hauteur imposée aux armoires du haut (sinon jusqu'au plafond) ;
 * `plafond` : plafond abaissé (92 po : la colonne de 90 po du buffet n'a plus 6 po au-dessus).
 */
function demoEclairage(hauts?: number, plafond?: number): ConfigScene {
  const brut = JSON.parse(JSON.stringify(demoCuisine));
  if (plafond) brut.plafond = plafond;
  if (hauts) {
    const tous = [...brut.elementsFixes, ...brut.zones.flatMap((z: { base?: unknown[]; variantes?: { modules: unknown[] }[] }) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])];
    for (const m of tous) if (m.type === "armoireHaut") m.hauteur = hauts;
  }
  return configSceneSchema.parse(appliquerOperations(brut, CLES_ECLAIRAGE_ARMOIRES.map((k) => ({ op: "style.offrir", style: k, defaut: DEFAUTS[k] }))).scene);
}
const choix = (s: ConfigScene, styles: Record<string, string> = {}): Choix => completerChoix(s, { variantes: VARIANTES, styles } as Partial<Choix>);

describe("éclairage des armoires : registre et défauts", () => {
  it("6 styles dans la section « Éclairage et assises » (groupe armoires), rôle de cadrage", () => {
    expect(CLES_ECLAIRAGE_ARMOIRES).toEqual(["lumiereSousHauts", "temperatureDel", "lumiereCorniche", "lumierePlinthe", "lumiereInterieur", "interrupteurDel"]);
    for (const k of CLES_ECLAIRAGE_ARMOIRES) {
      expect(groupeStyle(k)).toMatchObject({ groupe: "mobilier", surface: "armoires" });
      expect(ROLE_DU_STYLE[k]).toBeTruthy();
    }
    expect(STYLES.lumiereSousHauts.valeurs.map((v) => v.cle)).toEqual(["aucun", "ruban", "rondelles", "barre"]);
    expect(STYLES.temperatureDel.valeurs.map((v) => v.cle)).toEqual(["2700", "3000", "4000"]);
    expect(STYLES.interrupteurDel.valeurs.map((v) => v.cle)).toEqual(["mural", "gradateur", "detecteur"]);
  });

  it("3000 K = couleurs d'origine du moteur ; 2700 plus chaude, 4000 plus neutre (plus de bleu)", () => {
    expect(COULEURS_DEL["3000"]).toEqual({ lumiere: 0xffd9a8, bande: 0xfff0d8 });
    const bleu = (c: number) => c & 0xff;
    expect(bleu(COULEURS_DEL["2700"].lumiere)).toBeLessThan(bleu(COULEURS_DEL["3000"].lumiere));
    expect(bleu(COULEURS_DEL["4000"].lumiere)).toBeGreaterThan(bleu(COULEURS_DEL["3000"].lumiere));
  });

  it("scène sans ces styles (Annie) : rendu d'avant, rien au métré, ligne d'origine du devis, rien au client", () => {
    const c = completerChoix(BASE, { variantes: VARIANTES, styles: { lumiereSousHauts: "barre", temperatureDel: "2700" } } as Partial<Choix>);
    expect(c.styles?.lumiereSousHauts).toBeUndefined();
    expect(eclairageArmoires(BASE, c)).toMatchObject({ offert: false, sousHauts: "ruban", kelvin: "3000", corniche: false, plinthe: false, interieur: false });
    const m = calculerMetre(BASE, c, CATALOGUE_PILOTE);
    expect(m.lignes.filter((l) => l.cle.startsWith("del-"))).toEqual([]);
    expect((devisParSpecialite(BASE, c, CATALOGUE_PILOTE, m).electricite ?? []).join("\n")).toMatch(/DEL sous les armoires du haut : environ .* pi lin\., interrupteur à confirmer/);
    expect(mobilierClient(BASE, c)).toEqual([]);
    expect(texteChoix(BASE, CATALOGUE_PILOTE, c).join("\n")).not.toMatch(/Éclairage des armoires/);
  });

  it("gabarits : offerts d'office avec les défauts du rendu d'avant", () => {
    // salles de bain (C7) : leurs propres options, sans éclairage d'armoires
    for (const g of GABARITS_INTEGRES.filter((x) => x.piece !== "salle de bain")) {
      const s = g.scene();
      for (const k of CLES_ECLAIRAGE_ARMOIRES) expect(s.styles?.[k]?.defaut).toBe(DEFAUTS[k]);
      expect(eclairageArmoires(s, null)).toMatchObject({ offert: true, sousHauts: "ruban", kelvin: "3000", corniche: false, plinthe: false, interieur: false });
    }
  });
});

describe("éclairage des armoires : suites et quantités", () => {
  const s = demoEclairage();
  const boites = construireBoites(s, choix(s));

  it("suites sous les hauts (bas à 54 po), plinthes sous les bas ; corniche : 6 po sous le plafond", () => {
    expect(suitesSousHauts(boites).map((r) => r.len).sort((a, b) => a - b)).toEqual([17, 25, 33, 88]);
    expect(suitesPlinthe(boites).length).toBeGreaterThan(0);
    // hauts jusqu'au plafond : seule la colonne du buffet (90 po) laisse 6 po
    expect(suitesCorniche(boites, s.plafond).map((r) => [r.haut, r.len])).toEqual([[90, 14]]);
    expect(suitesCorniche(boites, 92)).toEqual([]);
    expect(suitesCorniche(construireBoites(demoEclairage(30), choix(demoEclairage(30))), 96).length).toBeGreaterThan(0);
  });

  it("rondelles : une aux ~18 po, au moins une", () => {
    expect(positionsRondelles(10)).toHaveLength(1);
    expect(positionsRondelles(33)).toHaveLength(2);
    expect(positionsRondelles(88)).toHaveLength(5);
    const p = positionsRondelles(88);
    expect(p[0]).toBeGreaterThan(0); expect(p[4]).toBeLessThan(88);
  });

  it("pi lin. de ruban, rondelles, transformateurs, commandes", () => {
    const ruban = quantitesEclairage(eclairageArmoires(s, choix(s)), boites, 96, 10);
    expect(ruban.sousHautsPi).toBeCloseTo((30 + 85 + 14 + 22) / 12, 1);
    expect(ruban.rondelles).toBe(0);
    expect(ruban.tiroirs).toBe(0); // intérieur non choisi
    expect(ruban.transformateurs).toBe(Math.ceil(ruban.watts / 48));
    expect(ruban.commandes).toBe(1);
    const tout = quantitesEclairage(eclairageArmoires(s, choix(s, { lumiereSousHauts: "rondelles", lumierePlinthe: "oui", lumiereInterieur: "oui" })), boites, 96, 10);
    expect(tout.sousHautsPi).toBe(0);
    expect(tout.rondelles).toBe(2 + 5 + 1 + 2);
    expect(tout.plinthePi).toBeGreaterThan(10);
    expect(tout.vitrees).toBe(1);
    expect(tout.tiroirs).toBe(10);
    expect(tout.commandes).toBe(2);
    const rien = quantitesEclairage(eclairageArmoires(s, choix(s, { lumiereSousHauts: "aucun" })), boites, 96, 10);
    expect(rien).toMatchObject({ sousHautsPi: 0, rondelles: 0, watts: 0, transformateurs: 0, commandes: 0 });
  });

  it("métré : lignes DEL (électricien, hors estimation) ; devis : DEL, transformateurs, commande choisie", () => {
    const c = choix(s, { lumiereSousHauts: "barre", temperatureDel: "4000", lumierePlinthe: "oui", interrupteurDel: "gradateur" });
    const m = calculerMetre(s, c, CATALOGUE_PILOTE);
    const del = m.lignes.filter((l) => l.cle.startsWith("del-"));
    expect(del.map((l) => l.cle)).toEqual(["del-sous-hauts", "del-plinthe", "del-transformateurs"]);
    expect(del.every((l) => !l.pourEstimation && l.role === null)).toBe(true);
    expect(del[0]).toMatchObject({ poste: "Barres DEL sous les armoires du haut", unite: "pi lin." });
    const ele = (devisParSpecialite(s, c, CATALOGUE_PILOTE, m).electricite ?? []).join("\n");
    expect(ele).toMatch(/barre linéaire en aluminium, environ 12,6 pi lin\., 4000 K/);
    expect(ele).toMatch(/Plinthe lumineuse sous les armoires du bas/);
    expect(ele).toMatch(/Transformateurs 24 V : \d+ de 60 W/);
    expect(ele).toMatch(/Commande : gradateur compatible DEL .* 2e commande/);
    expect(ele).not.toMatch(/interrupteur à confirmer\.\n?.*DEL sous/); // la ligne d'origine est remplacée
    expect(ele.match(/DEL sous les armoires du haut/g)).toHaveLength(1);
  });

  it("rien d'allumé : aucune ligne au devis", () => {
    const e = eclairageArmoires(s, choix(s, { lumiereSousHauts: "aucun" }));
    expect(lignesDevisElectricien(e, quantitesEclairage(e, boites, 96, 10))).toEqual([]);
  });
});

describe("éclairage des armoires : règles", () => {
  it("corniche grisée quand les hauts montent au plafond, permise sinon ; choix reçu corrigé", () => {
    const s = demoEclairage(undefined, 92);
    const i = valeursInterdites(s, choix(s)).filter((x) => x.cle === "lumiereCorniche");
    expect(i.map((x) => [x.regle, x.valeur])).toEqual([["corniche-plafond", "oui"]]);
    expect(i[0].groupeClient).not.toMatch(/[a-z]+[A-Z]/); // jamais d'identifiant côté client
    const { choix: corr, corrections } = corrigerChoix(s, choix(s, { lumiereCorniche: "oui" }));
    expect(corr.styles?.lumiereCorniche).toBe("non");
    expect(corrections[0]).toMatch(/Lumière au-dessus des armoires/);
    const bas = demoEclairage(30);
    expect(valeursInterdites(bas, choix(bas)).filter((x) => x.cle === "lumiereCorniche")).toEqual([]);
  });

  it("DEL sous les hauts grisée sans armoires du haut (salle de bain)", () => {
    const sdb0 = GABARITS_INTEGRES.find((g) => g.id === "sdb-bain-douche")!.scene();
    // le gabarit de salle de bain n'offre pas l'éclairage des armoires : on l'offre ici pour la règle
    const sdb = { ...sdb0, styles: { ...sdb0.styles, lumiereSousHauts: { defaut: "ruban" }, temperatureDel: { defaut: "3000" } } };
    const i = valeursInterdites(sdb, null).filter((x) => x.cle === "lumiereSousHauts").map((x) => x.valeur);
    expect(i).toEqual(["ruban", "rondelles", "barre"]);
    expect(problemesChoix(sdb, null).some((p) => p.regle === "del-sous-hauts" && p.niveau === "avertissement")).toBe(true);
  });

  it("rondelles sans cache-lumière : simple avertissement (règle de goût, désactivable)", () => {
    const s = demoEclairage();
    const p = problemesChoix(s, choix(s, { lumiereSousHauts: "rondelles" })).filter((x) => x.regle === "rondelles-cache-lumiere");
    expect(p).toHaveLength(1);
    expect(p[0].niveau).toBe("avertissement");
    expect(problemesChoix(s, choix(s, { lumiereSousHauts: "ruban" })).some((x) => x.regle === "rondelles-cache-lumiere")).toBe(false);
    const sans = { ...s, regles: { desactivees: ["rondelles-cache-lumiere"] } };
    expect(problemesChoix(sans, choix(sans, { lumiereSousHauts: "rondelles" })).some((x) => x.regle === "rondelles-cache-lumiere")).toBe(false);
  });
});

describe("éclairage des armoires : page client, récapitulatif, planche", () => {
  it("groupe « Éclairage des armoires » : seulement ce que le plan permet ; couleur et commande cachées si tout est éteint", () => {
    const s = demoEclairage();
    const g = mobilierClient(s, choix(s)).find((x) => x.surface === "armoires")!;
    expect(g.titre).toBe("Éclairage des armoires");
    expect(g.note).toMatch(/soir/);
    expect(g.styles.map((x) => x.cle)).toEqual(["lumiereSousHauts", "temperatureDel", "lumiereCorniche", "lumierePlinthe", "lumiereInterieur", "interrupteurDel"]);
    const eteint = mobilierClient(s, choix(s, { lumiereSousHauts: "aucun" })).find((x) => x.surface === "armoires")!;
    expect(eteint.styles.map((x) => x.cle)).toEqual(["lumiereSousHauts", "lumiereCorniche", "lumierePlinthe", "lumiereInterieur"]);
    // pas de place sous le plafond : la corniche n'est pas montrée
    const bas = demoEclairage(undefined, 92);
    expect(mobilierClient(bas, choix(bas)).find((x) => x.surface === "armoires")!.styles.map((x) => x.cle)).not.toContain("lumiereCorniche");
  });

  it("résumé du menu : sous les hauts et la couleur seulement", () => {
    const s = demoEclairage();
    const ecl = menuClient(s, CATALOGUE_PILOTE, choix(s, { lumiereSousHauts: "rondelles", temperatureDel: "2700", lumierePlinthe: "oui" })).find((x) => x.id === "eclairageArmoires");
    expect(ecl?.resume).toMatch(/Rondelles \(petits spots\), 2700 K, chaude/);
    expect(ecl?.resume).not.toMatch(/Oui|Non|Interrupteur/);
  });

  it("récapitulatif et planche : une ligne lisible", async () => {
    const s = demoEclairage();
    const c = choix(s, { lumiereSousHauts: "rondelles", temperatureDel: "2700", lumierePlinthe: "oui", interrupteurDel: "detecteur" });
    expect(texteEclairageArmoires(eclairageArmoires(s, c), s)).toBe("Éclairage des armoires : rondelles (petits spots) sous les armoires du haut, plinthe lumineuse, 2700 K chaude, détecteur de mouvement");
    expect(texteChoix(s, CATALOGUE_PILOTE, c).filter((l) => /Éclairage des armoires/.test(l))).toHaveLength(1);
    // les styles résumés ne sont pas répétés un par un
    expect(texteChoix(s, CATALOGUE_PILOTE, c).join("\n")).not.toMatch(/Commande de l'éclairage/);
    const { elementsDepuisChoix } = await import("./serveur/flux");
    const el = elementsDepuisChoix(s, CATALOGUE_PILOTE as never, c, "CUISINE").find((x) => x.cle === "eclairage");
    expect(el?.description).toMatch(/armoires : rondelles .* plinthe lumineuse, 2700 K chaude/);
  });

  it("allumer une lumière fait passer la page au soir", () => {
    expect(allumeLaLumiere({ lumiereSousHauts: "barre" })).toBe(true);
    expect(allumeLaLumiere({ temperatureDel: "4000" })).toBe(true);
    expect(allumeLaLumiere({ lumierePlinthe: "oui" })).toBe(true);
    expect(allumeLaLumiere({ lumiereSousHauts: "aucun" })).toBe(false);
    expect(allumeLaLumiere({ lumierePlinthe: "non", interrupteurDel: "gradateur" })).toBe(false);
    expect(allumeLaLumiere({ styleArmoires: "plat" })).toBe(false);
  });
});

describe("DEL sous les hauts : seulement au-dessus d'un comptoir (QA 2026-12-05)", () => {
  const haut = (x: number): Boite => ({ k: "haut", x, y: 0, z: 54, w: 30, d: 13, h: 30, m: "armoires", face: "y+" } as unknown as Boite);
  const comptoir = (x: number, w: number): Boite => ({ k: "comptoir", x, y: 0, z: 34.5, w, d: 25, h: 1.5, m: "comptoir" } as Boite);
  it("un haut à côté d'un frigo (rien dessous) n'a pas de DEL ; au-dessus du comptoir, oui", () => {
    expect(suitesSousHauts([haut(0)])).toEqual([]);
    expect(comptoirSous(haut(0), [comptoir(0, 30)])).toBe(36);
    const s = suitesSousHauts([haut(0), haut(30), comptoir(0, 30)]);
    expect(s.map((r) => [r.start, r.len])).toEqual([[0, 30]]);
  });
});
