/**
 * Gadgets de cuisine (lot 3, section G) : registre, rétrocompatibilité, placement, pose (gadget.poser), règles, menu
 * du client, métré, devis par métier, planche.
 */
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, modulesActifs, type Boite } from "./build";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { devisParSpecialite } from "./devis-specialites";
import { stylesClient } from "./scene/client";
import { contenuMenu, menuClient, sectionDuStyle } from "./scene/menu-client";
import { appliquerOperations, type Operation } from "./scene/operations";
import { problemesChoix, valeursInterdites, corrigerChoix } from "./scene/regles";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "./scene/schema";
import { ROLE_DU_STYLE, STYLES } from "./scene/styles";
import { CLES_GADGETS, gadgetApplicable, gadgetsChoisis, textePlancheGadgets } from "./scene/gadgets";
import { validerScene } from "./scene/valider";

const BASE = configSceneSchema.parse(demoCuisine);
const ops = (s: unknown, o: Operation[]): ConfigScene => configSceneSchema.parse(appliquerOperations(s as ConfigScene, o).scene);
const offrirTout = (s: unknown = demoCuisine) => ops(s, CLES_GADGETS.map((k) => ({ op: "style.offrir", style: k, defaut: STYLES[k].defaut }) as Operation));
const gadgets = (s: ConfigScene, c: Partial<Choix> | null) => construireBoites(s, c).filter((b): b is Boite & { gadget: NonNullable<Boite["gadget"]> } => !!b.gadget);
const sansGadget = (bs: Boite[]) => bs.filter((b) => !b.gadget);

describe("gadgets : registre et défauts", () => {
  it("12 options, défaut = rien d'ajouté, section « Gadgets », cadrage", () => {
    expect(CLES_GADGETS).toHaveLength(12);
    for (const k of CLES_GADGETS) {
      expect(ROLE_DU_STYLE[k]).toBeTruthy();
      expect(sectionDuStyle(k)).toBe("gadgets");
      expect(STYLES[k].valeurs.some((v) => v.cle === STYLES[k].defaut)).toBe(true);
    }
  });

  it("scène d'avant (Annie / Démo) : boîtes identiques, choix envoyés ignorés, rien de montré", () => {
    const avant = construireBoites(BASE, null);
    expect(construireBoites(BASE, { styles: { potFiller: "oui", prisesIlot: "trois", porteGarage: "rideau" } })).toEqual(avant);
    expect(stylesClient(BASE).some((x) => (CLES_GADGETS as string[]).includes(x.cle))).toBe(false);
    expect(gadgetsChoisis(BASE, completerChoix(BASE, null), modulesActifs(BASE, completerChoix(BASE, null)).map((a) => a.module))).toEqual([]);
    // garage à électros sans porte choisie : rendu d'origine
    const g = { variantes: { "mur-frigo": "garage" } };
    expect(construireBoites(BASE, g).filter((b) => b.module === "garage").every((b) => !b.gadget)).toBe(true);
  });

  it("offerts avec leurs défauts : même rendu qu'avant", () => {
    const s = offrirTout();
    expect(construireBoites(s, null)).toEqual(construireBoites(BASE, null));
    expect(construireBoites(s, { variantes: { "mur-frigo": "garage" } })).toEqual(construireBoites(BASE, { variantes: { "mur-frigo": "garage" } }));
  });
});

describe("gadgets : placement", () => {
  const s = offrirTout();
  const tout: Partial<Choix> = { styles: { potFiller: "oui", prisesIlot: "trois", tiroirRecharge: "oui", robinetSansContact: "oui", robinetAppoint: "eauBouillante", evierAtelier: "oui", barrePrises: "oui", savon: "oui", broyeur: "oui" } };

  it("accessoires posés sur le bon module, sans toucher aux autres boîtes", () => {
    const g = gadgets(s, tout);
    const par = (genre: string) => g.filter((b) => b.gadget.genre === genre);
    expect(par("potFiller")).toHaveLength(1);
    expect(par("potFiller")[0].module).toBe("plaque");
    expect(par("prise")).toHaveLength(3);
    expect(par("prise").every((b) => b.module === "ilot" && b.z > 35 && b.z < 36.1)).toBe(true);
    expect(par("recharge")[0].gadget.tiroir).toBe("ilot#0:t0");
    for (const genre of ["robinetCapteur", "robinetAppoint", "savon", "broyeur", "evierAtelier"]) expect(par(genre).map((b) => b.module)).toEqual(["evier"]);
    expect(par("robinetAppoint")[0].gadget.variante).toBe("eauBouillante");
    expect(par("barrePrises").length).toBeGreaterThan(0);
    expect(sansGadget(construireBoites(s, tout))).toEqual(construireBoites(BASE, null));
  });

  it("robinet de remplissage avec la cuisinière aussi ; identifiants stables", () => {
    const g = gadgets(s, { ...tout, variantes: { cuisson: "cuisiniere" } }).filter((b) => b.gadget.genre === "potFiller");
    expect(g.map((b) => b.module)).toEqual(["cuisiniere"]);
    expect(g[0].gadget.id).toBe("cuisiniere#pot");
  });

  it("garage à porte relevante ou à rideau (style ou champ du module)", () => {
    const c = { variantes: { "mur-frigo": "garage" }, styles: { porteGarage: "rideau" } };
    const g = gadgets(s, c).filter((b) => b.gadget.genre === "garage");
    expect(g).toHaveLength(1);
    expect(g[0].gadget.variante).toBe("rideau");
    expect(g[0].k).toBe("haut");
    // même emprise que le garage d'origine (le bas de 20 po et le haut)
    const avant = construireBoites(BASE, { variantes: { "mur-frigo": "garage" } }).filter((b) => b.module === "garage");
    const apres = construireBoites(s, c).filter((b) => b.module === "garage");
    expect(apres.map(({ x, y, z, w, d, h }) => ({ x, y, z, w, d, h }))).toEqual(avant.map(({ x, y, z, w, d, h }) => ({ x, y, z, w, d, h })));
    const champ = ops(demoCuisine, [{ op: "element.modifier", id: "garage", changements: { porte: "relevante" } }]);
    expect(gadgets(champ, { variantes: { "mur-frigo": "garage" } }).map((b) => b.gadget.variante)).toEqual(["relevante"]);
  });
});

describe("gadgets : pose (gadget.poser)", () => {
  it("cellier 24 po à la place du bas de 24 po : scène valide, cellier vitré dessiné", () => {
    const s = ops(demoCuisine, [{ op: "gadget.poser", type: "refroidisseur", dans: "bas-164" } as Operation]);
    expect(validerScene(s).erreurs).toEqual([]);
    const ref = gadgets(s, null).filter((b) => b.gadget.genre === "refroidisseur");
    expect(ref).toHaveLength(1);
    expect(ref[0].gadget.variante).toBe("vin");
    expect(ref[0].w * ref[0].d).toBeCloseTo(24 * 26, 3);
    expect(construireBoites(s, null).some((b) => b.module === "bas-164")).toBe(false);
    expect(problemesChoix(s, null).filter((p) => p.regle === "gadget-largeurs")).toEqual([]);
  });

  it("tiroir micro-ondes de 15 po dans un bas : morceaux gardés, avertissement de largeur", () => {
    const s = ops(demoCuisine, [{ op: "gadget.poser", type: "tiroirElectro", dans: "bas-evier", largeur: 15, cote: "debut", genre: "rechaud" } as Operation]);
    const mods = s.elementsFixes.filter((m) => "mur" in m && m.mur === "m-evier" && (m.id === "bas-evier" || m.type === "tiroirElectro"));
    expect(mods.map((m) => [m.type, "de" in m ? m.de : 0, "a" in m ? m.a : 0])).toEqual([["tiroirElectro", 131, 146], ["armoireBas", 146, 164]]);
    expect(problemesChoix(s, null).some((p) => p.regle === "gadget-largeurs")).toBe(true);
    const tir = gadgets(s, null).find((b) => b.gadget.genre === "tiroirElectro")!;
    expect(tir.gadget.variante).toBe("rechaud");
    expect(tir.z).toBe(19);
  });

  it("station café dans un haut (toutes les variantes qui l'ont), posée sur le comptoir", () => {
    const s = ops(demoCuisine, [{ op: "gadget.poser", type: "stationCafe", dans: "coin-haut", largeur: 24, cote: "debut" } as Operation]);
    expect(validerScene(s).erreurs).toEqual([]);
    const st = gadgets(s, null).find((b) => b.gadget.genre === "stationCafe")!;
    expect(st.z).toBe(36);
    expect(st.z + st.h).toBe(96);
    const mf = s.zones.find((z) => z.id === "mur-frigo")!;
    const avec = mf.variantes!.filter((v) => v.modules.some((m) => m.type === "stationCafe")).length;
    expect(avec).toBeGreaterThan(1);
  });

  it("refus : mauvaise armoire, trop large, id inconnu", () => {
    expect(() => appliquerOperations(demoCuisine, [{ op: "gadget.poser", type: "refroidisseur", dans: "coin-haut" } as Operation])).toThrow(/bas/);
    expect(() => appliquerOperations(demoCuisine, [{ op: "gadget.poser", type: "refroidisseur", dans: "bas-104", largeur: 24 } as Operation])).toThrow(/15 po/);
    expect(() => appliquerOperations(demoCuisine, [{ op: "gadget.poser", type: "stationCafe", dans: "rien" } as Operation])).toThrow(/introuvable/);
    expect(() => appliquerOperations(demoCuisine, [{ op: "gadget.poser", type: "stationCafe", dans: "coin-haut", genre: "vin" } as Operation])).toThrow(/genre/);
  });
});

describe("gadgets : règles et page client", () => {
  it("offerts seulement s'ils ont du sens dans le plan ; section « Gadgets » au menu", () => {
    const s = offrirTout();
    const cles = stylesClient(s).map((x) => x.cle).filter((k) => (CLES_GADGETS as string[]).includes(k));
    expect(cles).toContain("potFiller");
    expect(cles).toContain("porteGarage");
    expect(cles).not.toContain("tiroirElectro"); // aucun tiroir chauffant posé
    expect(cles).not.toContain("refroidisseur");
    expect(gadgetApplicable(s, "evierAtelier")).toBe(true);
    const c = completerChoix(s, null);
    expect(contenuMenu(s, CATALOGUE_PILOTE, c).styles.gadgets?.length).toBe(cles.length);
    expect(menuClient(s, CATALOGUE_PILOTE, c).some((x) => x.id === "gadgets")).toBe(true);
    expect(menuClient(BASE, CATALOGUE_PILOTE, completerChoix(BASE, null)).some((x) => x.id === "gadgets")).toBe(false);
  });

  it("évier trop étroit : évier atelier grisé ; sans îlot : prises grisées ; choix corrigé", () => {
    const etroit = ops(offrirTout(), [{ op: "element.modifier", id: "evier", changements: { a: 155 } }, { op: "element.retirer", id: "ilot" }]);
    const i = valeursInterdites(etroit, null);
    expect(i.find((x) => x.cle === "evierAtelier" && x.valeur === "oui")?.client).toMatch(/30 po/);
    expect(i.some((x) => x.cle === "prisesIlot" && x.valeur === "deux")).toBe(true);
    const { choix, corrections } = corrigerChoix(etroit, { styles: { prisesIlot: "trois" } });
    expect(choix.styles?.prisesIlot).toBe("non");
    expect(corrections.length).toBe(1);
  });

  it("eau bouillante : avertissement « prise sous l'évier »", () => {
    const s = offrirTout();
    expect(problemesChoix(s, { styles: { robinetAppoint: "eauBouillante" } }).some((p) => p.regle === "gadget-eau-bouillante")).toBe(true);
    expect(problemesChoix(s, null).some((p) => p.regle === "gadget-eau-bouillante")).toBe(false);
  });
});

describe("gadgets : métré, devis, planche", () => {
  const s = ops(offrirTout(), [{ op: "gadget.poser", type: "refroidisseur", dans: "bas-164", genre: "boissons" } as Operation]);
  const choix = completerChoix(s, { styles: { refroidisseur: "boissons", potFiller: "oui", prisesIlot: "deux", robinetAppoint: "eauBouillante", broyeur: "oui", savon: "oui" } });

  it("genre du module tant que le style n'est pas offert ; le choix du client sinon", () => {
    const seul = ops(demoCuisine, [{ op: "gadget.poser", type: "refroidisseur", dans: "bas-164", genre: "boissons" } as Operation]);
    expect(gadgets(seul, null).find((b) => b.gadget.genre === "refroidisseur")!.gadget.variante).toBe("boissons");
    expect(gadgets(s, null).find((b) => b.gadget.genre === "refroidisseur")!.gadget.variante).toBe("vin");
  });

  it("métré : une ligne par gadget, pas dans l'estimation", () => {
    const m = calculerMetre(s, choix, CATALOGUE_PILOTE);
    const l = m.lignes.filter((x) => x.cle.startsWith("gadget:"));
    expect(l.map((x) => x.poste)).toEqual(expect.arrayContaining(["Frigo à boissons 24 po sous le comptoir", "Robinet de remplissage (pot filler)", "Prises escamotables dans le comptoir de l'îlot", "Robinet d'eau bouillante instantanée", "Broyeur à déchets", "Distributeur de savon intégré"]));
    expect(l.find((x) => x.cle === "gadget:prisesIlot")!.quantiteNette).toBe(2);
    expect(l.every((x) => !x.pourEstimation)).toBe(true);
    // sans gadget : aucune ligne
    expect(calculerMetre(BASE, null, CATALOGUE_PILOTE).lignes.some((x) => x.cle.startsWith("gadget:"))).toBe(false);
  });

  it("devis du plombier, de l'électricien, de l'ébéniste et du comptoir ; aucun nom de mur", () => {
    const m = calculerMetre(s, choix, CATALOGUE_PILOTE);
    const d = devisParSpecialite(s, choix, CATALOGUE_PILOTE, m);
    expect(d.plomberie?.join("\n")).toMatch(/Robinet de remplissage au mur derrière la cuisson \(le mur de/);
    expect(d.plomberie?.join("\n")).toMatch(/eau bouillante/);
    expect(d.electricite?.join("\n")).toMatch(/2 prises escamotables/);
    expect(d.electricite?.join("\n")).toMatch(/Eau bouillante instantanée : prise 120 V sous l'évier/);
    expect(d.electricite?.join("\n")).toMatch(/Frigo à boissons 24 po/);
    expect(d.armoires?.join("\n")).toMatch(/Gadget : Frigo à boissons 24 po/);
    expect(d.comptoirs?.join("\n")).toMatch(/2 découpes rondes/);
    expect(JSON.stringify(d)).not.toMatch(/m-evier|Mur de l'évier/);
  });

  it("planche : plomberie avec l'évier, le reste avec les armoires", () => {
    const p = textePlancheGadgets(s, choix, modulesActifs(s, choix).map((a) => a.module));
    expect(p.evier).toEqual(expect.arrayContaining(["robinet de remplissage (pot filler)", "broyeur à déchets"]));
    expect(p.armoires).toEqual(expect.arrayContaining(["frigo à boissons 24 po sous le comptoir", "prises escamotables dans le comptoir de l'îlot (2)"]));
  });
});
