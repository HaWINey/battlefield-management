/**
 * Luminaires, tabourets et chaises au choix du client (scene/mobilier.ts) : défauts inchangés, répartition sur l'îlot,
 * hauteurs, encastrés, récapitulatif, métré et devis de l'électricien, poses du rendu.
 */
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, modulesActifs } from "./build";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { devisParSpecialite } from "./devis-specialites";
import { decorAuto } from "./rendu/modeles";
import { mobilierClient, stylesClient, texteChoix, verifierChoixClient } from "./scene/client";
import { encastres, hauteurAssise, placesMobilier } from "./scene/mobilier";
import { corrigerChoix, valeursInterdites } from "./scene/regles";
import { appliquerOperations } from "./scene/operations";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene, type Module } from "./scene/schema";
import { CLES_STYLES, groupeStyle, ROLE_DU_STYLE, STYLES } from "./scene/styles";
import { GABARITS_INTEGRES } from "./gabarits";

const BASE = configSceneSchema.parse(demoCuisine);
const CLES_MOBILIER = CLES_STYLES.filter((k) => groupeStyle(k)?.groupe === "mobilier" && groupeStyle(k)?.surface !== "armoires");
const demoMobilier = (): ConfigScene => configSceneSchema.parse(appliquerOperations(demoCuisine, CLES_MOBILIER.map((k) => ({ op: "style.offrir", style: k, defaut: STYLES[k].defaut }))).scene);
const moduleDe = (s: ConfigScene, c: Partial<Choix>, type: Module["type"]) => modulesActifs(s, completerChoix(s, c)).map((a) => a.module).find((m) => m.type === type)!;
const positions = (s: ConfigScene, c: Partial<Choix>, type: "luminaires" | "tabourets") => (moduleDe(s, c, type) as Extract<Module, { type: "luminaires" | "tabourets" }>).positions;

describe("mobilier : registre et défauts", () => {
  it("9 styles, défauts = rendu d'avant, rôle pour le cadrage", () => {
    expect(CLES_MOBILIER).toEqual(["styleLuminaires", "finiLuminaires", "nombreLuminaires", "encastres", "styleTabourets", "finiTabourets", "nombreTabourets", "styleChaises", "finiChaises"]);
    expect(STYLES.styleLuminaires.valeurs.map((v) => v.cle)).toEqual(["globe", "cloche", "cage", "lineaire", "lanterne", "dome"]);
    expect(STYLES.styleTabourets.valeurs.map((v) => v.cle)).toEqual(["classique", "bois", "industriel", "rembourre", "rotin", "bloc"]);
    for (const k of CLES_MOBILIER) expect(ROLE_DU_STYLE[k]).toBeTruthy();
  });

  it("scène sans ces styles (Annie) : boîtes identiques, choix envoyés ignorés", () => {
    const avant = construireBoites(BASE, null);
    expect(construireBoites(BASE, { styles: { nombreLuminaires: "3", styleLuminaires: "lineaire", nombreTabourets: "5" } })).toEqual(avant);
    expect(mobilierClient(BASE, null)).toEqual([]);
    expect(texteChoix(BASE, CATALOGUE_PILOTE, completerChoix(BASE, null)).join("\n")).not.toMatch(/Luminaires|Tabourets|encastr/);
  });

  it("offerts avec leurs défauts : mêmes positions qu'au plan ; seules les hauteurs automatiques", () => {
    const s = demoMobilier();
    expect(positions(s, {}, "luminaires")).toEqual([[87, 86], [123, 86]]);
    expect(positions(s, {}, "tabourets")).toEqual([[72, 96], [98, 96], [124, 96]]);
    const lum = moduleDe(s, {}, "luminaires") as Extract<Module, { type: "luminaires" }>;
    expect(lum.hauteurBas).toBe(36 + 32); // comptoir 34,5 + 1,5
    expect((moduleDe(s, {}, "tabourets") as Extract<Module, { type: "tabourets" }>).hauteurAssise).toBe(25);
    expect(hauteurAssise(43.5)).toBe(31); // bar
    expect(encastres(s, completerChoix(s, null), [])).toEqual([]);
  });
});

describe("mobilier : nombre et répartition", () => {
  it("3 suspensions sur la longueur de l'îlot, au milieu du comptoir", () => {
    const s = demoMobilier();
    expect(positions(s, { styles: { nombreLuminaires: "3" } }, "luminaires")).toEqual([[75, 86.5], [105, 86.5], [135, 86.5]]);
    expect(positions(s, { styles: { nombreLuminaires: "1" } }, "luminaires")).toEqual([[105, 86.5]]);
    // linéaire : une seule barre, le long de l'îlot
    expect(positions(s, { styles: { styleLuminaires: "lineaire", nombreLuminaires: "3" } }, "luminaires")).toEqual([[105, 86.5]]);
    const barre = construireBoites(s, { styles: { styleLuminaires: "lineaire" } }).filter((b) => b.module === "luminaires" && b.lampe);
    expect(barre).toHaveLength(1);
    expect(barre[0].w).toBe(54); // 60 % de 90 po, arrondi à 6
    expect(barre[0].d).toBe(4);
  });

  it("tabourets : automatique = 24 po par place, du côté repas, plafonné", () => {
    const s = demoMobilier();
    // îlot de 78 po + 2 × 6 de débord = 90 po → 3 places (mêmes que le plan de la cuisine Démo)
    expect(positions(s, { styles: { nombreTabourets: "auto" } }, "tabourets")).toEqual([[72, 96], [98, 96], [124, 96]]);
    expect(positions(s, { styles: { nombreTabourets: "2" } }, "tabourets")).toEqual([[85, 96], [111, 96]]);
    // 5 places demandées sur 90 po : 4 au plus (20 po par place au minimum)
    expect(positions(s, { styles: { nombreTabourets: "5" } }, "tabourets")).toHaveLength(4);
  });

  it("encastrés : grille par pièce (hors contexte), comptés au métré et au devis de l'électricien", () => {
    const s = demoMobilier();
    const c = completerChoix(s, { styles: { encastres: "oui", nombreLuminaires: "3", styleLuminaires: "cloche", finiLuminaires: "laiton" } });
    const enc = encastres(s, c, modulesActifs(s, c).map((a) => a.module));
    expect(enc.length).toBe(14); // cuisine 4 × 3 moins 2 sous des suspensions, salle à manger 2 × 2
    expect(enc.some((e) => e.piece === "sdb" || e.piece === "Salle de bain")).toBe(false);
    const m = calculerMetre(s, c, CATALOGUE_PILOTE);
    expect(m.lignes.find((l) => l.cle === "encastres")?.quantiteNette).toBe(14);
    expect(m.lignes.find((l) => l.cle === "luminaires")?.quantiteNette).toBe(3);
    expect(m.lignes.filter((l) => l.cle === "encastres" || l.cle === "luminaires").every((l) => !l.pourEstimation)).toBe(true);
    const ele = devisParSpecialite(s, c, CATALOGUE_PILOTE, m).electricite!.join("\n");
    expect(ele).toMatch(/- Suspensions : 3, dont 3 au-dessus de l'îlot \(cloche en métal, fini laiton\), bas à 68 po du plancher/);
    expect(ele).toMatch(/- Encastrés au plafond : 14 \(10 \+ 4\)/);
    // linéaire : une seule sortie
    const cl = completerChoix(s, { styles: { styleLuminaires: "lineaire" } });
    expect(calculerMetre(s, cl, CATALOGUE_PILOTE).lignes.find((l) => l.cle === "luminaires")?.quantiteNette).toBe(1);
    expect(devisParSpecialite(s, cl, CATALOGUE_PILOTE, calculerMetre(s, cl, CATALOGUE_PILOTE)).electricite!.join("\n")).toMatch(/Suspensions : 1, dont 1 au-dessus de l'îlot \(linéaire \(une longue barre\) de 54 po, fini noir mat\)/);
  });
});

describe("mobilier : client, récapitulatif, rendu", () => {
  it("page client : sections présentes, fini caché pour les modèles d'origine, choix vérifiés", () => {
    const s = demoMobilier();
    const g = mobilierClient(s, null);
    expect(g.map((x) => x.surface)).toEqual(["luminaires", "tabourets", "chaises"]);
    expect(g[0].styles.map((x) => x.cle)).toEqual(["styleLuminaires", "nombreLuminaires", "encastres"]); // globe : pas de fini
    expect(mobilierClient(s, { styles: { styleLuminaires: "lineaire" } })[0].styles.map((x) => x.cle)).toEqual(["styleLuminaires", "finiLuminaires", "encastres"]);
    expect(mobilierClient(s, { styles: { styleTabourets: "bois" } })[1].styles.map((x) => x.cle)).toEqual(["styleTabourets", "finiTabourets", "nombreTabourets"]);
    expect(stylesClient(s).map((x) => x.cle)).toEqual(CLES_MOBILIER);
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { styleLuminaires: "cloche", finiLuminaires: "laiton", nombreTabourets: "auto" } })).not.toBeNull();
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { styleLuminaires: "lustre" } })).toBeNull();
  });

  it("récapitulatif : une ligne par élément", () => {
    const s = demoMobilier();
    const t = texteChoix(s, CATALOGUE_PILOTE, completerChoix(s, { styles: { styleLuminaires: "cloche", finiLuminaires: "laiton", nombreLuminaires: "3", encastres: "oui", styleTabourets: "bois", finiTabourets: "noyer", styleChaises: "rotin" } }));
    expect(t).toContain("Luminaires : 3 suspensions, cloche en métal, fini laiton");
    expect(t).toContain("Lumières encastrées au plafond : oui (14)");
    expect(t).toContain("Tabourets : 3, bois, dossier bas, noyer");
    expect(t).toContain("Chaises : 6, rotin, chêne naturel");
    expect(t.join("\n")).not.toMatch(/Style des luminaires|Couleur des tabourets/);
    // défauts : modèles d'origine, sans couleur
    const d = texteChoix(s, CATALOGUE_PILOTE, completerChoix(s, null));
    expect(d).toContain("Luminaires : 2 suspensions, globe en verre opalin");
    expect(d).toContain("Tabourets : 3, métal classique");
  });

  it("décor : modèles d'origine par défaut, modèles fabriqués pour un style choisi", () => {
    const s = demoMobilier();
    const def = decorAuto(s, construireBoites(s, null), null);
    expect(def.filter((p) => p.nom === "suspension")).toHaveLength(2);
    expect(def.filter((p) => p.nom === "tabouret")).toHaveLength(3);
    expect(def.filter((p) => p.nom === "chaise")).toHaveLength(6);
    const c = { styles: { styleLuminaires: "cloche", finiLuminaires: "laiton", nombreLuminaires: "3", styleTabourets: "bois", finiTabourets: "noyer", styleChaises: "rembourre" } } as Partial<Choix>;
    const p = decorAuto(s, construireBoites(s, c), c);
    const lum = p.filter((x) => x.nom === "luminaire");
    expect(lum).toHaveLength(3);
    expect(lum.every((x) => x.style === "cloche" && x.fini === "laiton" && x.pos.z === 68 && x.remplace === "tout")).toBe(true);
    const tab = p.filter((x) => x.nom === "assise" && x.genre === "tabouret");
    expect(tab.map((x) => [x.style, x.fini, x.hauteur])).toEqual(Array(3).fill(["bois", "noyer", 25]));
    expect(p.filter((x) => x.nom === "assise" && x.genre === "chaise" && x.style === "rembourre")).toHaveLength(6);
    // linéaire : une pose tournée le long de l'îlot (axe x : rotation 0), avec sa longueur
    const lin = decorAuto(s, construireBoites(s, { styles: { styleLuminaires: "lineaire" } }), { styles: { styleLuminaires: "lineaire" } }).filter((x) => x.nom === "luminaire");
    expect(lin).toHaveLength(1);
    expect(lin[0].longueur).toBe(54);
    expect(Math.abs(lin[0].rotation)).toBe(0);
  });

  it("gabarits : options offertes d'office avec les défauts d'origine", () => {
    // salles de bain (C7) : ni suspensions ni assises (section « Éclairage et assises » cachée)
    for (const gi of GABARITS_INTEGRES.filter((x) => x.piece !== "salle de bain")) {
      const g = configSceneSchema.parse(gi.scene());
      for (const k of CLES_MOBILIER) expect(g.styles?.[k]?.defaut).toBe(STYLES[k].defaut);
    }
  });
});

describe("mobilier : places le long du comptoir (QA 2026-12-05)", () => {
  // îlot de 60 po, porte-à-faux de 13 po, débord latéral de 1 po (comme une vraie cuisine) : 62 po côté repas
  const petitIlot = (): ConfigScene => {
    const s = demoMobilier();
    const j = JSON.parse(JSON.stringify(s)) as ConfigScene;
    const mods = [...j.elementsFixes, ...j.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])];
    for (const m of mods) if (m.type === "ilot") Object.assign(m, { w: 60, debord: 13, debordLateral: 1 });
    // places du plan données par leur CENTRE (erreur courante) : 7 po trop à droite et trop loin du comptoir
    for (const m of mods) if (m.type === "tabourets") m.positions = [[66 + 8, 107], [66 + 30, 107], [66 + 52, 107]];
    return configSceneSchema.parse(j);
  };

  it("Démo (90 po) : 4 tabourets au plus, 3 « selon la longueur » ; 5 grisé avec la raison", () => {
    const s = demoMobilier();
    expect(placesMobilier(modulesActifs(s, completerChoix(s, null)).map((a) => a.module))).toEqual({ tabourets: 4, luminaires: 3 });
    const i = valeursInterdites(s, null).filter((x) => x.cle === "nombreTabourets");
    expect(i.map((x) => x.valeur)).toEqual(["5"]);
    expect(i[0].client).toBe("Il n'y a de la place que pour 4 tabourets.");
    expect(valeursInterdites(s, null).some((x) => x.cle === "nombreLuminaires")).toBe(false);
  });

  it("îlot de 60 po : 2 tabourets au plus ; 3, 4 et 5 grisés ; 5 reçu revient au défaut ; chaque nombre permis change la 3D", () => {
    const s = petitIlot();
    expect(valeursInterdites(s, null).filter((x) => x.cle === "nombreTabourets").map((x) => x.valeur)).toEqual(["3", "4", "5"]);
    expect(corrigerChoix(s, { styles: { nombreTabourets: "5" } }).choix.styles?.nombreTabourets).toBe("origine");
    expect(positions(s, { styles: { nombreTabourets: "auto" } }, "tabourets")).toHaveLength(2);
    expect(positions(s, { styles: { nombreTabourets: "2" } }, "tabourets")).toHaveLength(2);
    expect(positions(s, { styles: { nombreTabourets: "5" } }, "tabourets")).toHaveLength(2);
    expect(positions(s, { styles: { nombreLuminaires: "3" } }, "luminaires")).toHaveLength(3);
  });

  it("places du plan : gardées en nombre, ramenées le long du porte-à-faux et dans la longueur du comptoir", () => {
    const s = petitIlot();
    const ps = positions(s, {}, "tabourets");
    expect(ps).toHaveLength(3);
    const ilot = modulesActifs(s, completerChoix(s, null)).map((a) => a.module).find((m) => m.type === "ilot") as Extract<Module, { type: "ilot" }>;
    for (const [x, y] of ps) {
      expect(x + 7).toBeGreaterThanOrEqual(ilot.x - 1 + 7 - 0.01);
      expect(x + 7).toBeLessThanOrEqual(ilot.x + ilot.w + 1 - 7 + 0.01);
      expect(y + 7).toBeCloseTo(ilot.y + ilot.d + 13 - 4, 0); // 4 po sous le porte-à-faux
    }
    const xs = ps.map((p) => p[0]).sort((a, b) => a - b);
    expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(18);
  });
});

describe("chaises : jamais l'une dans l'autre (QA 2026-12-05)", () => {
  it("6 chaises sur une table de 56 po : 2 par côté et 1 à chaque bout ; Démo (84 po) inchangé", async () => {
    const { repartitionChaises } = await import("./scene/mobilier");
    expect(repartitionChaises(6, 56)).toEqual({ cotes: [2, 2], bouts: 2 });
    expect(repartitionChaises(6, 84)).toEqual({ cotes: [3, 3], bouts: 0 });
    expect(repartitionChaises(4, 40)).toEqual({ cotes: [2, 2], bouts: 0 });
    const s = configSceneSchema.parse(demoCuisine);
    const j = JSON.parse(JSON.stringify(s)) as ConfigScene;
    for (const m of j.elementsFixes) if (m.type === "table") Object.assign(m, { w: 40, d: 56 });
    const sieges = construireBoites(configSceneSchema.parse(j), null).filter((b) => b.module === "table" && b.z === 0 && b.h === 18);
    expect(sieges).toHaveLength(6);
    for (let a = 0; a < sieges.length; a++) for (let b = a + 1; b < sieges.length; b++) {
      const A = sieges[a], B = sieges[b];
      expect(A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.d && B.y < A.y + A.d).toBe(false);
    }
  });
});
