/**
 * Moulures au choix du client (scene/moulures.ts, M1 à M7 du lot 3) : défauts inchangés, tracés (couronne, cache-
 * lumière, plinthes, cadrages), pièces (corbeaux, pilastres, panneaux, cantonnière), règles, métré, devis, textes.
 */
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites } from "./build";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { devisParSpecialite } from "./devis-specialites";
import { stylesClient, texteChoix } from "./scene/client";
import { contenuMenu, menuClient } from "./scene/menu-client";
import { calculerMoulures, moulureSansObjet, quantitesMoulures, styleDuModuleMoulure, texteMoulures } from "./scene/moulures";
import { CLES_MOULURES } from "./scene/moulures-liste";
import { corrigerChoix, valeursInterdites } from "./scene/regles";
import { appliquerOperations } from "./scene/operations";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "./scene/schema";
import { ROLE_DU_STYLE, STYLES } from "./scene/styles";
import { tachesPrevues3d } from "./chantier-3d";

const BASE = configSceneSchema.parse(demoCuisine);

/** Démo avec les moulures offertes ; hauts du dessus de comptoir à `hauteurHauts` po (54 + h, plafond 96). */
function demoMoulures(hauteurHauts = 36): ConfigScene {
  const brut = JSON.parse(JSON.stringify(demoCuisine)) as { zones: { id: string; variantes?: { id: string; modules: Record<string, unknown>[] }[] }[] };
  for (const z of brut.zones) for (const v of z.variantes ?? []) for (const m of v.modules) if (m.type === "armoireHaut" && (m.id === "haut-gauche" || m.id === "haut-droite")) m.hauteur = hauteurHauts;
  return configSceneSchema.parse(appliquerOperations(brut, CLES_MOULURES.map((k) => ({ op: "style.offrir", style: k, defaut: STYLES[k].defaut }))).scene);
}
const AVEC_HAUTS: Partial<Choix> = { variantes: { "dessus-comptoir": "armoires" } };
const choix = (styles: Record<string, string>, base: Partial<Choix> = AVEC_HAUTS): Partial<Choix> => ({ ...base, styles });

describe("moulures : registre et défauts", () => {
  it("10 styles, défauts = rendu d'avant, rôle pour le cadrage", () => {
    expect([...CLES_MOULURES]).toEqual(["couronne", "cacheLumiere", "plinthes", "cadrages", "corbeaux", "cantonniere", "panneauxFin", "pilastres", "couleurMoulures", "couleurPlinthes"]);
    for (const k of CLES_MOULURES) expect(ROLE_DU_STYLE[k]).toBeTruthy();
    expect(STYLES.couronne.valeurs.map((v) => v.cle)).toEqual(["aucune", "simple", "etagee", "plafond"]);
    expect(STYLES.plinthes.valeurs.map((v) => v.cle)).toEqual(["origine", "plate3", "moderne4", "colonial5", "carree6"]);
  });

  it("scène sans ces styles (Annie) : boîtes identiques, rien de dessiné, choix envoyés ignorés", () => {
    const avant = construireBoites(BASE, null);
    expect(construireBoites(BASE, { styles: { couronne: "etagee", plinthes: "carree6", cadrages: "sans" } })).toEqual(avant);
    // seuls les panneaux de fin des paliers (règle de placement, toutes les scènes) sont posés
    const m = calculerMoulures(BASE, { styles: { couronne: "etagee", corbeaux: "volutes" } });
    expect(m.traces).toEqual([]);
    expect(m.pieces.every((p) => p.genre === "panneauFin" && p.palier)).toBe(true);
    expect(texteChoix(BASE, CATALOGUE_PILOTE, completerChoix(BASE, null)).join("\n")).not.toMatch(/couronne|Plinthes|Corbeaux/i);
    expect(menuClient(BASE, CATALOGUE_PILOTE, completerChoix(BASE, null)).map((x) => x.id)).not.toContain("moulures");
  });

  it("offerts avec leurs défauts : boîtes identiques, aucun tracé", () => {
    const s = demoMoulures();
    expect(calculerMoulures(s, AVEC_HAUTS)).toEqual({ traces: [], pieces: [] });
    const sansStyles = { ...s, styles: undefined };
    const strip = (bs: ReturnType<typeof construireBoites>) => bs.map((b) => ({ ...b }));
    expect(strip(construireBoites(s, AVEC_HAUTS))).toEqual(strip(construireBoites(sansStyles as ConfigScene, AVEC_HAUTS)));
  });
});

describe("moulures : tracés et pièces", () => {
  it("couronne étagée et cache-lumière : devant + bouts exposés des deux hauts, retour au mur", () => {
    const s = demoMoulures();
    const m = calculerMoulures(s, choix({ couronne: "etagee", cacheLumiere: "profile" }));
    const cou = m.traces.filter((t) => t.genre === "couronne");
    // les deux hauts du dessus de comptoir (90 po) et la colonne du buffet (90 po aussi)
    const hautsEvier = cou.filter((t) => t.chemin.every((p) => p[1] <= 14));
    expect(hautsEvier).toHaveLength(2);
    for (const t of cou) {
      expect(t.chemin[0][2]).toBe(90); // dessus des hauts : 54 + 36
      expect(t.style).toBe("etagee");
      expect(t.materiau).toBe("armoiresHaut");
    }
    const cache = m.traces.filter((t) => t.genre === "cacheLumiere" && t.chemin.every((p) => p[1] <= 14));
    expect(cache).toHaveLength(2);
    expect(cache.every((t) => t.chemin.every((p) => p[2] === 54))).toBe(true);
    // haut-gauche (105 → 122) : 17 po de devant + retours exposés de 13 po (la hotte à 104 ne touche pas le haut)
    const total = hautsEvier.reduce((x, t) => x + t.longueur, 0);
    expect(total).toBeGreaterThan(17 + 25);
  });

  it("couronne : hauts jusqu'au plafond → rien ; « jusqu'au plafond » sous 18 po (bande + couronne)", () => {
    const plein = demoMoulures(42);
    // hauts à 96 po : rien sur eux ; seule la colonne du buffet (90 po) reçoit la couronne
    const t42 = calculerMoulures(plein, choix({ couronne: "simple" })).traces;
    expect(t42.every((t) => t.chemin.every((p) => p[2] === 90 && p[0] >= 188))).toBe(true);
    const s = demoMoulures(30); // dessus à 84 : 12 po d'espace
    const t = calculerMoulures(s, choix({ couronne: "plafond" })).traces.find((x) => x.genre === "couronne")!;
    expect(t.style).toBe("plafond");
    expect(t.hauteur).toBe(12);
    const bas = demoMoulures(18); // dessus à 72 : 24 po → refusé par la règle de goût
    const i = valeursInterdites(bas, choix({ couronne: "simple" }));
    expect(i.some((x) => x.regle === "couronne-plafond" && x.valeur === "plafond")).toBe(true);
    expect(corrigerChoix(bas, choix({ couronne: "plafond" })).choix.styles?.couronne).toBe("aucune");
    // règle de goût désactivable
    expect(valeursInterdites({ ...bas, regles: { desactivees: ["couronne-plafond"] } }, choix({})).some((x) => x.regle === "couronne-plafond")).toBe(false);
  });

  it("plinthes coloniales et cadrages : boîtes d'origine retirées, tracés en onglet d'un mur à l'autre", () => {
    const s = demoMoulures();
    const c = choix({ plinthes: "colonial5", cadrages: "coloniaux", couleurPlinthes: "blanc" });
    const bs = construireBoites(s, c);
    expect(bs.some((b) => b.moulure === "plinthe" || b.moulure === "cadrage")).toBe(false);
    expect(bs.some((b) => b.moulure === "rebord" && b.m === "blanc")).toBe(true);
    const m = calculerMoulures(s, c);
    const pl = m.traces.filter((t) => t.genre === "plinthe");
    expect(pl.length).toBeGreaterThan(0);
    // au moins une chaîne passe d'un mur à un autre (coin en onglet)
    expect(pl.some((t) => new Set(t.murs).size > 1)).toBe(true);
    expect(pl.every((t) => t.materiau === "blanc" && t.chemin.every((p) => p[2] === 0))).toBe(true);
    const cad = m.traces.filter((t) => t.genre === "cadrage");
    // fenêtres (3) et porte de la salle de bain : têtes ; passages pleine hauteur : rien
    expect(cad.length).toBeGreaterThanOrEqual(4);
    expect(cad.every((t) => t.chemin.length === 4 || t.chemin.length === 2)).toBe(true);
    // couleur seule : boîtes d'origine recolorées
    const recol = construireBoites(s, choix({ couleurPlinthes: "bois" }));
    expect(recol.filter((b) => b.moulure === "plinthe").every((b) => b.m === "bois")).toBe(true);
    // sans cadrage : pas de tracé de cadrage
    expect(calculerMoulures(s, choix({ cadrages: "sans" })).traces.filter((t) => t.genre === "cadrage")).toEqual([]);
  });

  it("corbeaux à volutes sous le porte-à-faux de l'îlot, pilastres aux bouts", () => {
    const s = demoMoulures();
    const m = calculerMoulures(s, choix({ corbeaux: "volutes", pilastres: "oui" }));
    const cor = m.pieces.filter((p) => p.genre === "corbeau");
    expect(cor).toHaveLength(2); // îlot de 78 po : un par 36 po
    for (const p of cor) {
      expect(p.z1).toBe(34.5);
      expect(p.o[1]).toBeCloseTo(91, 5); // dos du panneau arrière (y = 90 + 1), côté tabourets
      expect(p.n[0]).toBeCloseTo(0, 9);
      expect(p.n[1]).toBe(1);
      expect(p.saillie).toBe(12);
    }
    expect(m.pieces.filter((p) => p.genre === "pilastre")).toHaveLength(4);
    // équerres : en métal noir
    expect(calculerMoulures(s, choix({ corbeaux: "equerres" })).pieces.every((p) => p.materiau === "noir")).toBe(true);
  });

  it("corbeaux : porte-à-faux de moins de 10 po → grisés et cachés", () => {
    const s = demoMoulures();
    const brut = JSON.parse(JSON.stringify(s));
    brut.elementsFixes.find((m: { id?: string }) => m.id === "ilot").debord = 8;
    const court = configSceneSchema.parse(brut);
    expect(calculerMoulures(court, choix({ corbeaux: "droits" })).pieces).toEqual([]);
    expect(valeursInterdites(court, choix({})).filter((i) => i.cle === "corbeaux").map((i) => i.valeur)).toEqual(["droits", "volutes", "equerres"]);
    expect(moulureSansObjet(court, AVEC_HAUTS, "corbeaux")).toBe(true);
    expect(moulureSansObjet(s, AVEC_HAUTS, "corbeaux")).toBe(false);
  });

  it("cantonnière : entre les deux hauts qui encadrent la fenêtre de l'évier ; sans hauts → grisée", () => {
    const s = demoMoulures();
    const p = calculerMoulures(s, choix({ cantonniere: "arquee" })).pieces.find((x) => x.genre === "cantonniere")!;
    expect(p.largeur).toBe(172 - 122);
    expect(p.z1).toBe(90);
    expect(p.saillie).toBe(13);
    const sans = valeursInterdites(s, { variantes: { "dessus-comptoir": "aucune" } }).filter((i) => i.cle === "cantonniere");
    expect(sans.map((i) => i.valeur)).toEqual(["droite", "arquee"]);
    expect(moulureSansObjet(s, { variantes: { "dessus-comptoir": "aucune" } }, "cantonniere")).toBe(true);
  });

  it("panneaux de fin : aux bouts exposés des rangées ; shaker sur les panneaux de l'îlot", () => {
    const s = demoMoulures();
    const m = calculerMoulures(s, choix({ panneauxFin: "shaker" }));
    const pans = m.pieces.filter((p) => p.genre === "panneauFin");
    expect(pans.length).toBeGreaterThan(2);
    expect(pans.filter((p) => p.surPanneau)).toHaveLength(2);
    expect(calculerMoulures(s, choix({ panneauxFin: "plat" })).pieces.some((p) => p.surPanneau)).toBe(false);
  });

  it("couleur des moulures : murs, blanc, bois", () => {
    const s = demoMoulures();
    for (const [c, m] of [["murs", "murs"], ["blanc", "blanc"], ["bois", "bois"]] as const) {
      expect(calculerMoulures(s, choix({ couronne: "simple", couleurMoulures: c })).traces[0].materiau).toBe(m);
    }
  });

  it("élément touché → style de la section", () => {
    expect(styleDuModuleMoulure("moulures:corbeau")).toBe("corbeaux");
    expect(styleDuModuleMoulure("moulures:plinthe")).toBe("plinthes");
    expect(styleDuModuleMoulure("mur:x")).toBeNull();
  });
});

describe("moulures : client, métré, devis", () => {
  it("section « Moulures » du menu ; options sans objet cachées", () => {
    const s = demoMoulures();
    const c = completerChoix(s, { variantes: { "dessus-comptoir": "aucune" } });
    const menu = contenuMenu(s, CATALOGUE_PILOTE, c);
    expect(menu.styles.moulures).toBeDefined();
    expect(menu.styles.moulures).not.toContain("cantonniere");
    expect(menu.styles.moulures).toContain("cacheLumiere"); // le haut du buffet
    expect(menu.styles.moulures).toContain("plinthes");
    expect(menuClient(s, CATALOGUE_PILOTE, c).map((x) => x.id)).toContain("moulures");
    expect(stylesClient(s).length).toBeGreaterThanOrEqual(10);
  });

  it("textes : récapitulatif et planche", () => {
    const s = demoMoulures();
    const c = choix({ couronne: "etagee", cacheLumiere: "profile", corbeaux: "volutes", plinthes: "colonial5", cadrages: "coloniaux", couleurPlinthes: "blanc" });
    const t = texteMoulures(s, c).join(" | ");
    expect(t).toMatch(/couronne étagée \(2 pièces\)/);
    expect(t).toMatch(/corbeaux à volutes sous l'îlot/);
    expect(t).toMatch(/plinthes coloniale 5 po, cadrages coloniaux, blanc/);
    expect(texteMoulures(s, AVEC_HAUTS)).toEqual([]);
  });

  it("métré par type (pi lin. + 10 %), devis ébéniste et menuisier de finition, tâche du chantier", () => {
    const s = demoMoulures();
    const c = choix({ couronne: "etagee", cacheLumiere: "plat", plinthes: "carree6", cadrages: "plats", corbeaux: "droits", cantonniere: "droite", panneauxFin: "shaker", pilastres: "oui" });
    const m = calculerMetre(s, c, CATALOGUE_PILOTE);
    const l = (k: string) => m.lignes.find((x) => x.cle === k);
    expect(l("moulures")).toBeUndefined();
    for (const k of ["moulures:plinthes", "moulures:cadrages", "moulures:couronne", "moulures:cacheLumiere", "moulures:cantonniere"]) {
      expect(l(k)?.unite).toBe("pi lin.");
      expect(l(k)?.perte).toBe(10);
      expect(l(k)!.quantiteCommande).toBeGreaterThanOrEqual(l(k)!.quantiteNette);
    }
    expect(l("moulures:corbeaux")?.quantiteNette).toBe(2);
    expect(l("moulures:pilastres")?.quantiteNette).toBe(4);
    const q = quantitesMoulures(calculerMoulures(s, c));
    expect(l("moulures:couronne")!.quantiteNette).toBeCloseTo(q.couronne / 12, 1);
    const d = devisParSpecialite(s, c, CATALOGUE_PILOTE, m);
    expect(d.armoires!.join("\n")).toMatch(/Moulure couronne : étagée/);
    expect(d.armoires!.join("\n")).toMatch(/Corbeaux : 2, droits/);
    expect(d.moulures!.join("\n")).toMatch(/Plinthes : carrée 6 po/);
    expect(d.moulures!.join("\n")).toMatch(/Cadrages : plats/);
    const plan = tachesPrevues3d(m, d, {});
    expect(plan.taches.some((t) => /Moulures|Plinthes/.test(t.nom))).toBe(true);
    // rien d'offert : la ligne d'avant
    expect(calculerMetre(BASE, null, CATALOGUE_PILOTE).lignes.some((x) => x.cle === "moulures")).toBe(true);
  });
});
