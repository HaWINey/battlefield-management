import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites } from "./build";
import { appliquerOperations, ErreurOperation } from "./scene/operations";
import { choixParDefaut, type ConfigScene } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { cadreCoin, compteCoin, detecterCoins, facadesCoin, plateauxCoin, resoudreCoin, type ModuleCoin } from "./scene/coins";
import { corrigerChoix, problemesChoix, raisonClient, raisonInterdit, REGLES, REGLES_DESACTIVABLES, valeursInterdites } from "./scene/regles";
import { stylesClient, verifierChoixClient } from "./scene/client";
import { calculerMetre } from "./metre";
import { facadesDe } from "./rendu/ouvrants";
import { appliquerReglagesOptions, erreursReglages, reglagesOptionsValides, reglageStyleAffiche, REGLAGES_VIDES } from "./reglages-options";
import { GABARITS_INTEGRES } from "./gabarits";

const copie = (): ConfigScene => JSON.parse(JSON.stringify(demoCuisine));

/** Cuisine en L simple : mur du haut (0,0)→(200,0), mur de droite (200,0)→(200,150). */
function cuisineL(coin?: Partial<ModuleCoin>): ConfigScene {
  const s: ConfigScene = {
    version: 1, unite: "po", plafond: 96,
    pieces: [{ id: "p", nom: "Cuisine", polygone: [[0, 0], [200, 0], [200, 150], [0, 150]] }],
    murs: [
      { id: "m-haut", de: [0, 0], a: [200, 0] }, { id: "m-droite", de: [200, 0], a: [200, 150] },
      { id: "m-bas", de: [200, 150], a: [0, 150] }, { id: "m-gauche", de: [0, 150], a: [0, 0] },
    ],
    elementsFixes: [
      { type: "armoireBas", id: "bas-haut", mur: "m-haut", de: 100, a: 200 },
      { type: "armoireBas", id: "bas-droite", mur: "m-droite", de: 26, a: 100 },
    ],
    zones: [],
    finis: { armoiresBas: { catalogue: "armoires", defaut: "blanc-pur" }, armoiresHaut: { catalogue: "armoires", defaut: "blanc-pur" }, comptoir: { catalogue: "comptoirs", defaut: "quartz" }, poignees: { catalogue: "quincaillerie", defaut: "noir-mat" } },
    vues: [], client: { titre: "Essai" },
  };
  if (coin) {
    s.elementsFixes = [
      { type: "armoireBas", id: "bas-haut", mur: "m-haut", de: 100, a: 164 },
      { type: "armoireBas", id: "bas-droite", mur: "m-droite", de: 36, a: 100 },
      { type: "armoireCoin", id: "coin", mur: "m-haut", murCoin: "m-droite", coin: "carrousel", ...coin } as ModuleCoin,
    ];
  }
  return s;
}

describe("armoires de coin", () => {
  it("repère du coin : X le long du mur principal, Y le long de l'autre, vers la pièce", () => {
    const s = cuisineL();
    const f = cadreCoin(s.murs[0], s.murs[1]);
    expect(f.c).toEqual([200, 0]);
    expect(f.ux).toEqual([-1, 0]);
    expect(f.uy).toEqual([0, 1]);
    expect(() => cadreCoin(s.murs[0], s.murs[2])).toThrow(/équerre/);
  });

  it("carrousel 36 × 36 : deux jambes en L, comptoir continu, porte pliante à deux battants, deux plateaux", () => {
    const s = cuisineL({});
    expect(validerScene(s).ok).toBe(true);
    const bs = construireBoites(s).filter((b) => b.module === "coin");
    const jambes = bs.filter((b) => b.coinPart);
    expect(jambes).toHaveLength(2);
    expect(jambes[0]).toMatchObject({ x: 164, y: 0, w: 36, d: 26 });
    expect(jambes[1]).toMatchObject({ x: 174, y: 26, w: 26, d: 10 });
    const comptoirs = bs.filter((b) => b.k === "comptoir");
    // deux jambes + une bande de débord devant les portes de chaque jambe (build/comptoirs.ts)
    expect(comptoirs).toHaveLength(4);
    const c = jambes[0].coin!;
    expect(c.type).toBe("carrousel");
    const f = facadesCoin(c);
    expect(f.map((x) => x.genre)).toEqual(["porte", "porte"]);
    expect(f[1].replie).toBe(true);
    // charnière du battant A au bout loin du coin (x = 164), du battant B près du coin
    const pivotA = f[0].charniere === "a" ? f[0].p : f[0].q;
    expect(pivotA[0]).toBeCloseTo(164);
    expect(plateauxCoin(c)).toHaveLength(2);
    expect(compteCoin(c)).toMatchObject({ portes: 1, tiroirs: 0, poignees: 1 });
  });

  it("aveugle : remplissage de 3 po, porte au bout loin du coin, côté du mort", () => {
    const s = cuisineL({ coin: "aveugle", longueur: 42 });
    s.elementsFixes[0] = { type: "armoireBas", id: "bas-haut", mur: "m-haut", de: 100, a: 158 };
    s.elementsFixes[1] = { type: "armoireBas", id: "bas-droite", mur: "m-droite", de: 26, a: 100 };
    expect(validerScene(s).ok).toBe(true);
    const c = construireBoites(s).find((b) => b.coin)!.coin!;
    expect(c.enL).toBe(false);
    expect(c.cote).toBe("droite");
    const f = facadesCoin(c);
    expect(f.map((x) => x.genre)).toEqual(["remplissage", "porte"]);
    const r = f[0];
    expect(Math.hypot(r.p[0] - r.q[0], r.p[1] - r.q[1])).toBeCloseTo(3);
    expect(compteCoin(c).tiroirs).toBe(1);
  });

  it("le type choisi par le client garde l'emprise : carrousel → diagonale ou aveugle ; aveugle seul → reste aveugle", () => {
    const s = cuisineL({ longueur: 48 });
    s.elementsFixes[0] = { type: "armoireBas", id: "bas-haut", mur: "m-haut", de: 100, a: 152 };
    s.styles = { typeCoinBas: { defaut: "origine" } };
    // 36 × 36 : la porte d'un aveugle serait trop étroite
    expect(raisonInterdit(valeursInterdites(cuisineL({ coin: "carrousel" }), null), "style", "typeCoinBas", "aveugle")).toBeNull(); // style non offert
    const petit = cuisineL({});
    petit.styles = { typeCoinBas: { defaut: "origine" } };
    expect(raisonInterdit(valeursInterdites(petit), "style", "typeCoinBas", "aveugle")).toMatch(/trop étroite/);
    const diag = construireBoites(s, { styles: { typeCoinBas: "diagonale" } }).find((b) => b.coin)!.coin!;
    expect(diag.type).toBe("diagonale");
    const av = construireBoites(s, { styles: { typeCoinBas: "aveugleLeMans" } });
    expect(av.find((b) => b.coin)!.coin!).toMatchObject({ type: "aveugle", amenagement: "leMans" });
    // aveugle dans une emprise en L : la jambe B devient un caisson ordinaire, avec ses portes
    const jambeB = av.filter((b) => b.module === "coin" && b.k === "caisson" && !b.coinPart);
    expect(jambeB).toHaveLength(1);
    expect(facadesDe(jambeB[0], "x").length).toBeGreaterThan(0);
    const seul = cuisineL({ coin: "aveugle" });
    seul.elementsFixes[1] = { type: "armoireBas", id: "bas-droite", mur: "m-droite", de: 26, a: 100 };
    seul.styles = { typeCoinBas: { defaut: "origine" } };
    expect(construireBoites(seul, { styles: { typeCoinBas: "carrousel" } }).find((b) => b.coin)!.coin!.type).toBe("aveugle");
    const interdits = valeursInterdites(seul, choixParDefaut(seul));
    expect(raisonInterdit(interdits, "style", "typeCoinBas", "carrousel")).toMatch(/armoire en L/i);
    expect(raisonInterdit(interdits, "style", "typeCoinBas", "aveugleLeMans")).toBeNull();
  });

  it("carrousel trop peu profond : refusé par la validation (règle coin-carrousel-profondeur)", () => {
    const s = cuisineL({ profondeur: 22 });
    const v = validerScene(s);
    expect(v.ok).toBe(false);
    expect(v.erreurs.join(" ")).toMatch(/24 po de profondeur/);
  });

  it("carrousel et tablettes ouvertes : niveau imposé", () => {
    const s = cuisineL({ coin: "tablettesOuvertes", niveau: "bas" });
    expect(validerScene(s).ok).toBe(false);
  });

  it("détection : deux bas qui se touchent dans un coin sans remplissage = avertissement", () => {
    const s = cuisineL();
    const d = detecterCoins(s.murs, s.elementsFixes as never);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ mur: "m-haut", murCoin: "m-droite", moduleA: "bas-haut", moduleB: "bas-droite", propose: "carrousel" });
    expect(d[0].probleme).toMatch(/remplissage de 3 po/);
    expect(validerScene(s).avertissements.join(" ")).toMatch(/poignées se cognent/);
    // avec 3 po de remplissage : rien à signaler
    s.elementsFixes[1] = { type: "armoireBas", id: "bas-droite", mur: "m-droite", de: 29, a: 100 };
    expect(detecterCoins(s.murs, s.elementsFixes as never)).toHaveLength(0);
  });

  it("coin.poser : raccourcit les rangées et pose le bon coin ; la scène reste valide", () => {
    const r = appliquerOperations(cuisineL(), [{ op: "coin.poser" }]);
    const s = r.scene as ConfigScene;
    const coin = s.elementsFixes.find((m) => m.type === "armoireCoin") as ModuleCoin;
    expect(coin).toMatchObject({ mur: "m-haut", murCoin: "m-droite", coin: "carrousel", niveau: "bas" });
    expect(s.elementsFixes.find((m) => m.id === "bas-haut")).toMatchObject({ de: 100, a: 164 });
    expect(s.elementsFixes.find((m) => m.id === "bas-droite")).toMatchObject({ de: 36, a: 100 });
    const v = validerScene(s);
    expect(v.ok).toBe(true);
    expect(v.avertissements.join(" ")).not.toMatch(/se cognent/);
    expect(() => appliquerOperations(s, [{ op: "coin.poser" }])).toThrow(ErreurOperation);
  });

  it("Démo : coin du bas mal résolu signalé, coin.poser choisit l'aveugle (garde-manger dans une variante)", () => {
    const s = copie();
    const v = validerScene(s);
    expect(v.ok).toBe(true);
    expect(v.avertissements.join(" ")).toMatch(/coin-bas.*bas-coin.*remplissage/);
    const r = appliquerOperations(s, [{ op: "coin.poser", niveau: "bas" }]);
    const coin = (r.scene as ConfigScene).elementsFixes.find((m) => m.type === "armoireCoin") as ModuleCoin;
    expect(coin.coin).toBe("aveugle");
    expect(validerScene(r.scene).ok).toBe(true);
  });

  it("métré : un caisson de coin, ses façades et son texte", () => {
    const s = cuisineL({});
    const m = calculerMetre(s, null, []);
    const coins = m.caissons.filter((c) => /Coin|Carrousel/.test(c.type));
    expect(coins).toHaveLength(1);
    expect(coins[0]).toMatchObject({ zone: "bas", largeur: 36, nombre: 1 });
    // 2 bas ordinaires + le coin
    expect(m.lignes.find((l) => l.cle === "armoires:bas")?.quantiteNette).toBe(3);
    expect(m.coins?.[0]).toMatch(/Carrousel/);
  });
});

describe("règles", () => {
  it("chaque règle a un identifiant unique, un titre et une description en français ; seules celles de goût se désactivent", () => {
    expect(new Set(REGLES.map((r) => r.id)).size).toBe(REGLES.length);
    for (const r of REGLES) { expect(r.titre.length).toBeGreaterThan(5); expect(r.description.length).toBeGreaterThan(20); }
    expect(REGLES_DESACTIVABLES).toEqual(REGLES.filter((r) => r.genre === "gout").map((r) => r.id));
  });

  it("prise encastrée : le fini des poignées est grisé avec sa raison", () => {
    const s = cuisineL();
    s.styles = { formePoignees: { defaut: "barre" } };
    expect(raisonInterdit(valeursInterdites(s, { styles: { formePoignees: "barre" } } as never), "role", "poignees")).toBeNull();
    expect(raisonInterdit(valeursInterdites(s, { styles: { formePoignees: "encastree" } } as never), "role", "poignees")).toMatch(/quincaillerie/);
  });

  it("format × pose : poses impossibles grisées, et corrigées dans les choix reçus", () => {
    const s = cuisineL();
    s.styles = { formatDosseret: { defaut: "origine" }, poseDosseret: { defaut: "origine" } };
    const i = valeursInterdites(s, { styles: { formatDosseret: "4x4" } } as never);
    expect(raisonInterdit(i, "style", "poseDosseret", "chevrons")).toMatch(/allongé/);
    expect(raisonInterdit(i, "style", "poseDosseret", "droite")).toBeNull();
    const c = corrigerChoix(s, { styles: { formatDosseret: "4x4", poseDosseret: "chevrons" } } as never);
    expect(c.choix.styles?.poseDosseret).toBe("origine");
    expect(c.corrections[0]).toMatch(/Pose du dosseret/);
  });

  it("dosseret derrière la hotte : grisé sans hotte", () => {
    const s = cuisineL();
    s.styles = { hauteurDosseret: { defaut: "origine" } };
    expect(raisonInterdit(valeursInterdites(s), "style", "hauteurDosseret", "hotte")).toMatch(/pas de hotte/);
    const h = copie();
    h.styles = { hauteurDosseret: { defaut: "origine" } };
    expect(raisonInterdit(valeursInterdites(h), "style", "hauteurDosseret", "hotte")).toBeNull();
  });

  it("porte vitrée en bas : refusée ; cannelé grisé s'il y a des portes vitrées (règle de goût, désactivable)", () => {
    const s = cuisineL();
    (s.elementsFixes[0] as { vitree?: boolean }).vitree = true;
    expect(validerScene(s).erreurs.join(" ")).toMatch(/vitrée seulement/);
    const h = copie();
    h.styles = { styleArmoiresHaut: { defaut: "shaker" } };
    const choix = { variantes: { "mur-frigo": "vitrees" } };
    expect(raisonInterdit(valeursInterdites(h, choix), "style", "styleArmoiresHaut", "rainure")).toMatch(/cannelé/);
    h.regles = { desactivees: ["cannele-vitre"] };
    expect(raisonInterdit(valeursInterdites(h, choix), "style", "styleArmoiresHaut", "rainure")).toBeNull();
    expect(() => appliquerOperations(h, [{ op: "regles.desactiver", regles: ["plaque-hotte"] }])).toThrow(/goût/);
  });

  it("variantes : celle qui retire la hotte d'une cuisson ou met des tabourets sans porte-à-faux est grisée", () => {
    const s = cuisineL();
    s.elementsFixes.push({ type: "plaqueEtFour", id: "plaque", mur: "m-haut", de: 20, a: 50 });
    s.zones = [{ id: "hotte", titre: "Hotte", visibleClient: true, defaut: "avec", variantes: [
      { id: "avec", titre: "Hotte cheminée", modules: [{ type: "hotteCheminee", id: "h", mur: "m-haut", de: 20, a: 50 }] },
      { id: "sans", titre: "Sans hotte", modules: [] },
    ] }, { id: "ilot", titre: "Îlot", visibleClient: true, defaut: "a", variantes: [
      { id: "a", titre: "Îlot avec porte-à-faux", modules: [{ type: "ilot", id: "i", x: 60, y: 70, w: 60, d: 24, face: "y-" }, { type: "tabourets", id: "t", positions: [[70, 110]] }] },
      { id: "b", titre: "Îlot double", modules: [{ type: "ilot", id: "i", x: 60, y: 70, w: 60, d: 24, face: "y-", doubleFace: 12 }, { type: "tabourets", id: "t", positions: [[70, 110]] }] },
    ] }];
    const i = valeursInterdites(s, choixParDefaut(s));
    expect(raisonInterdit(i, "variante", "hotte", "sans")).toMatch(/hotte est requise/);
    expect(raisonInterdit(i, "variante", "ilot", "b")).toMatch(/porte-à-faux/);
    expect(raisonInterdit(i, "variante", "ilot", "a")).toBeNull();
    // côté client : la phrase de la règle, jamais l'identifiant d'un module
    expect(raisonClient(i, "variante", "ilot", "b")).toEqual({ precis: "Des tabourets demandent un comptoir qui dépasse d'au moins 10 po.", groupe: "Des tabourets demandent un comptoir qui dépasse d'au moins 10 po." });
    for (const x of i) { expect(x.client).not.toMatch(/«/); expect(x.groupeClient).not.toMatch(/«/); }
    expect(problemesChoix(s, { variantes: { hotte: "sans", ilot: "a" } }).map((p) => p.regle)).toContain("plaque-hotte");
  });

  it("styles : valeurs offertes réduites par la scène (réglages) ; le défaut toujours offert", () => {
    const s = cuisineL();
    s.styles = { formePoignees: { defaut: "barre", offertes: ["barre", "bouton"] } };
    expect(stylesClient(s)[0].valeurs.map((v) => v.cle)).toEqual(["barre", "bouton"]);
    expect(verifierChoixClient(s, [], { styles: { formePoignees: "encastree" } })).toBeNull();
  });

  it("Démo : aucune erreur nouvelle, rien de grisé (lien d'Annie inchangé)", () => {
    const s = copie();
    expect(validerScene(s).ok).toBe(true);
    expect(valeursInterdites(s)).toEqual([]);
  });
});

describe("réglages des options (Réglages → Configurateur 3D)", () => {
  it("réglage vide : la scène ne change pas (comportement d'avant)", () => {
    const g = GABARITS_INTEGRES[0].scene();
    expect(appliquerReglagesOptions(g, REGLAGES_VIDES).scene).toEqual(g);
    expect(reglageStyleAffiche(REGLAGES_VIDES, "formePoignees")).toMatchObject({ offert: true, defaut: "barre" });
    expect(reglageStyleAffiche(REGLAGES_VIDES, "typeCoinBas").offert).toBe(false);
  });

  it("nettoie le JSON : clés inconnues, valeurs hors registre, règles non désactivables", () => {
    const r = reglagesOptionsValides(JSON.stringify({ styles: { formePoignees: { offert: true, defaut: "bouton", valeurs: ["bouton", "barre", "zzz"] }, inconnu: { offert: true } }, reglesDesactivees: ["cannele-vitre", "plaque-hotte"] }));
    expect(r.styles).toEqual({ formePoignees: { offert: true, defaut: "bouton", valeurs: ["bouton", "barre"] } });
    expect(r.reglesDesactivees).toEqual(["cannele-vitre"]);
  });

  it("applique : style retiré, valeurs et défaut, visibilité, finis du rôle, règles ; refuse un défaut hors des valeurs", () => {
    const g = GABARITS_INTEGRES[0].scene();
    const r = reglagesOptionsValides({
      styles: { finitionPeinture: { offert: false }, formePoignees: { offert: true, defaut: "bouton", valeurs: ["bouton", "encastree"] }, styleArmoires: { offert: true, defaut: "plat", visibleClient: false } },
      finis: { comptoir: { offerts: ["quartz-blanc-pur", "quartz-calacatta"], defaut: "quartz-calacatta" } },
      reglesDesactivees: ["cannele-vitre"],
    });
    const s = appliquerReglagesOptions(g, r).scene;
    expect(s.styles?.finitionPeinture).toBeUndefined();
    expect(s.styles?.formePoignees).toEqual({ defaut: "bouton", offertes: ["bouton", "encastree"] });
    expect(s.styles?.styleArmoires).toEqual({ defaut: "plat", visibleClient: false });
    expect(s.finis.comptoir).toMatchObject({ offerts: ["quartz-blanc-pur", "quartz-calacatta"], defaut: "quartz-calacatta" });
    expect(s.regles).toEqual({ desactivees: ["cannele-vitre"] });
    expect(validerScene(s).erreurs).toEqual([]);
    expect(stylesClient(s).find((x) => x.cle === "formePoignees")!.valeurs.map((v) => v.cle)).toEqual(["bouton", "encastree"]);
    expect(erreursReglages(reglagesOptionsValides({ styles: { formePoignees: { offert: true, defaut: "barre", valeurs: ["bouton"] } } }))[0]).toMatch(/par défaut/);
    expect(erreursReglages(reglagesOptionsValides({ styles: { formatDosseret: { offert: true, defaut: "4x4" }, poseDosseret: { offert: true, defaut: "chevrons" } } })).join(" ")).toMatch(/allongé/);
  });
});

describe("raisons côté client", () => {
  it("coins : le détail nomme le coin (éditeur, MCP), le client voit une phrase courte et la mesure sans identifiant", () => {
    const s = cuisineL({});
    s.elementsFixes.push({ type: "armoireCoin", id: "coin-g", mur: "m-haut", murCoin: "m-gauche", coin: "aveugle" } as never);
    s.styles = { typeCoinBas: { defaut: "origine" } };
    const i = valeursInterdites(s);
    expect(raisonInterdit(i, "style", "typeCoinBas", "carrousel")).toMatch(/coin-g/);
    const c = raisonClient(i, "style", "typeCoinBas", "carrousel")!;
    expect(c.groupe).toBe("Ces coins demandent plus d'espace le long du mur.");
    expect(c.precis).not.toMatch(/coin-g|«/);
  });
});
