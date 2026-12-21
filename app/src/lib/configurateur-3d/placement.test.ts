import { describe, expect, it } from "vitest";
import { construireBoites, type Boite } from "./build";
import { appliquerOperations } from "./scene/operations";
import { completerChoix, configSceneSchema, type ConfigScene, type Module } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { problemesChoix } from "./scene/regles";
import { clesBoites, facadesDe, rangeesFacade, repereFace } from "./rendu/ouvrants";
import { nichesColonne } from "./build/modules";

/** Cuisine en L : mur du haut (0,0)→(200,0), mur de droite (200,0)→(200,150). */
function cuisine(mods: Module[], extra: Partial<ConfigScene> = {}): ConfigScene {
  return configSceneSchema.parse({
    version: 1, unite: "po", plafond: 96,
    pieces: [{ id: "p", nom: "Cuisine", polygone: [[0, 0], [200, 0], [200, 150], [0, 150]] }],
    murs: [
      { id: "m-haut", de: [0, 0], a: [200, 0] }, { id: "m-droite", de: [200, 0], a: [200, 150] },
      { id: "m-bas", de: [200, 150], a: [0, 150] }, { id: "m-gauche", de: [0, 150], a: [0, 0] },
    ],
    elementsFixes: mods,
    zones: [],
    finis: { armoiresBas: { catalogue: "armoires", defaut: "blanc-pur" }, armoiresHaut: { catalogue: "armoires", defaut: "blanc-pur" }, comptoir: { catalogue: "comptoirs", defaut: "quartz-blanc-pur" }, poignees: { catalogue: "quincaillerie", defaut: "noir-mat" }, dosseret: { catalogue: "dosserets", defaut: "zellige-blanc-casse" } },
    vues: [], client: { titre: "Essai" },
    ...extra,
  });
}
const de = (s: ConfigScene, id: string) => construireBoites(s, null).filter((b) => b.module === id);
const caisse = (bs: Boite[], k: Boite["k"]) => bs.find((b) => b.k === k)!;
const cuisiniere: Module = { type: "cuisiniere", id: "cuis", mur: "m-haut", de: 60, a: 90 };
const hautCuisson = (extra: object = {}): Module => ({ type: "armoireHaut", id: "haut-cuisson", mur: "m-haut", de: 60, a: 90, hauteur: "plafond", ...extra } as Module);

describe("hottes et armoire du haut au-dessus de la cuisson", () => {
  it("sans hotte : l'armoire du haut commence à 30 po au-dessus de la cuisson, son haut reste au plafond", () => {
    const h = caisse(de(cuisine([cuisiniere, hautCuisson()]), "haut-cuisson"), "haut");
    expect(h.z).toBe(66);
    expect(h.z + h.h).toBe(96);
  });

  it("hotte encastrée : bas à 66 po, 6 po de haut, l'armoire au-dessus commence à 72 po", () => {
    const s = cuisine([cuisiniere, hautCuisson(), { type: "hotteEncastree", id: "hotte", mur: "m-haut", de: 60, a: 90 } as Module]);
    const hotte = de(s, "hotte").find((b) => b.hotte)!;
    expect(hotte.z).toBe(66);
    expect(hotte.h).toBe(6);
    const h = caisse(de(s, "haut-cuisson"), "haut");
    expect(h.z).toBe(72);
    expect(h.z + h.h).toBe(96);
    expect(validerScene(s).erreurs).toEqual([]);
  });

  it("micro-ondes à hotte intégrée : bas à 30 po du comptoir, 16 po de haut ; dégagement réglable", () => {
    const s = cuisine([cuisiniere, hautCuisson(), { type: "microHotte", id: "micro", mur: "m-haut", de: 60, a: 90, degagement: 32 } as Module]);
    const m = de(s, "micro").find((b) => b.hotte)!;
    expect(m.z).toBe(68);
    expect(caisse(de(s, "haut-cuisson"), "haut").z).toBe(84);
    expect(() => cuisine([{ type: "microHotte", id: "m", mur: "m-haut", de: 60, a: 90, degagement: 20 } as Module])).toThrow();
  });

  it("hotte cheminée : auvent à 30 po au-dessus de la cuisson ; une armoire au-dessus = erreur", () => {
    const s = cuisine([cuisiniere, { type: "hotteCheminee", id: "hotte", mur: "m-haut", de: 60, a: 90 } as Module]);
    expect(Math.min(...de(s, "hotte").map((b) => b.z))).toBeCloseTo(65.8);
    const r = validerScene(cuisine([cuisiniere, { type: "hotteCheminee", id: "hotte", mur: "m-haut", de: 60, a: 90 } as Module, hautCuisson()]));
    expect(r.erreurs.some((e) => /au-dessus de la hotte cheminée/.test(e))).toBe(true);
  });

  it("une boîte (fausse hotte) à 15,5 po de la cuisson : ERREUR avec la correction ; une hotte trop basse aussi", () => {
    const s = cuisine([cuisiniere, { type: "boite", id: "fausse-hotte", x: 64, y: 0, z: 51.5, w: 22, d: 20, h: 2.5, materiau: "inox" } as Module]);
    const p = problemesChoix(s, completerChoix(s, null)).filter((x) => x.regle === "hauteur-cuisson");
    expect(p).toHaveLength(1);
    expect(p[0].niveau).toBe("erreur");
    expect(p[0].message).toMatch(/15,5 po au-dessus.*hotteEncastree/);
    const t = cuisine([cuisiniere, { type: "hotteEncastree", id: "basse", mur: "m-haut", de: 60, a: 90, z: 60 } as Module]);
    expect(validerScene(t).erreurs.some((e) => /« basse ».*retirer son « z »/.test(e))).toBe(true);
    // la règle « cuisson sans hotte » reconnaît les nouvelles hottes
    const u = cuisine([cuisiniere, { type: "hotteEncastree", id: "h", mur: "m-haut", de: 60, a: 90 } as Module]);
    expect(validerScene(u).avertissements.some((e) => /sans hotte/.test(e))).toBe(false);
  });

  it("dosseret « jusqu'aux armoires » : il monte jusqu'au bas de l'armoire raccourcie au-dessus de la cuisson", () => {
    const s = cuisine([cuisiniere, hautCuisson(), { type: "armoireHaut", id: "h2", mur: "m-haut", de: 90, a: 130 }, { type: "dosseret", id: "dos", mur: "m-haut", de: 40, a: 130 } as Module], { styles: { hauteurDosseret: { defaut: "armoires" } } });
    const bandes = de(s, "dos");
    expect(Math.max(...bandes.map((b) => b.z + b.h))).toBe(66);
    expect(bandes.some((b) => b.z === 54 && b.x === 60)).toBe(true);
  });
});

describe("colonnes : niches d'électros et portes empilées", () => {
  const face = (b: Boite) => facadesDe(b, "k").filter((o) => o.i === 0);

  it("une colonne de 96 po : deux portes empilées (bas jusqu'à 84 po, haut au-dessus)", () => {
    const b = caisse(de(cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 0, a: 24, hauteur: "plafond" }]), "c"), "colonne");
    const f = face(b);
    expect(f.map((o) => o.genre)).toEqual(["porte", "porte"]);
    // colonne seule (aucun haut voisin) : environ 2/3 en bas, 1/3 en haut
    expect(f[0].z1).toBeCloseTo(65 - 1 / 16);
    expect(facadesDe(b, "k").filter((o) => o.i === 1)).toHaveLength(0);
    expect(f[1].facade).toBe("haut");
    // une colonne de 80 po ou moins : une seule porte, comme avant
    const c = caisse(de(cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 0, a: 24, hauteur: 70 }]), "c"), "colonne");
    expect(rangeesFacade(c, repereFace(c).bas, repereFace(c).top)).toBeNull();
  });

  it("micro-ondes au niveau des yeux : porte dessous, porte au-dessus, la niche sans porte", () => {
    const s = cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 0, a: 30, hauteur: "plafond", electro: "microOndes" } as Module]);
    const bs = de(s, "c"), b = caisse(bs, "colonne");
    expect(b.niches).toEqual([{ z0: 54, z1: 72, genre: "microOndes" }]);
    const f = face(b);
    expect(f.map((o) => `${o.genre}:${o.facade}`)).toEqual(["porte:colonne", "porte:haut"]);
    expect(f[0].z1).toBeLessThanOrEqual(54);
    expect(f[1].z0).toBeGreaterThanOrEqual(72);
    // la façade du micro-ondes (verre) est dessinée dans la niche
    expect(bs.some((x) => x.m === "verreFonce" && x.z >= 54 && x.z + x.h <= 72)).toBe(true);
    expect(validerScene(s).erreurs).toEqual([]);
  });

  it("four : deux tiroirs dessous ; four + micro : tiroirs, four, micro, porte au-dessus", () => {
    const four = caisse(de(cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 0, a: 30, hauteur: "plafond", electro: "four" } as Module]), "c"), "colonne");
    expect(face(four).map((o) => o.genre)).toEqual(["tiroir", "tiroir", "porte"]);
    const fm = caisse(de(cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 0, a: 30, hauteur: "plafond", electro: "fourMicro" } as Module]), "c"), "colonne");
    expect(fm.niches?.map((n) => n.genre)).toEqual(["four", "microOndes"]);
    expect(face(fm).map((o) => o.genre)).toEqual(["tiroir", "tiroir", "porte"]);
    expect(nichesColonne("microOndes", 100, 0, 96)).toEqual([]);
  });
});

describe("coins : alignement, charnières, dégagement des électros", () => {
  it("coin du haut sans hauteur : même bas et même haut que les hauts voisins (plafond compris)", () => {
    const s = cuisine([
      { type: "armoireHaut", id: "h1", mur: "m-haut", de: 100, a: 176, hauteur: "plafond" },
      { type: "armoireHaut", id: "h2", mur: "m-droite", de: 24, a: 60, hauteur: "plafond" },
      { type: "armoireCoin", id: "coin", mur: "m-haut", murCoin: "m-droite", niveau: "haut", coin: "diagonale" } as Module,
    ], { plafond: 100 });
    const c = de(s, "coin").find((b) => b.coin)!;
    expect(c.z).toBe(54);
    expect(c.z + c.h).toBe(100);
  });

  it("une porte seule collée au coin a sa charnière du côté opposé au coin", () => {
    const s = cuisine([
      { type: "armoireHaut", id: "h1", mur: "m-haut", de: 164, a: 176 },
      { type: "armoireHaut", id: "h2", mur: "m-droite", de: 24, a: 36 },
      { type: "armoireCoin", id: "coin", mur: "m-haut", murCoin: "m-droite", niveau: "haut", coin: "diagonale" } as Module,
    ]);
    const bs = construireBoites(s, null), cles = clesBoites(bs);
    const porte = (id: string) => { const b = bs.find((x) => x.module === id && x.k === "haut")!; return facadesDe(b, cles.get(b)!)[0]; };
    // m-haut : le coin est au bout (x = 200) → charnière au début ; m-droite : le coin est au début (y = 0) → à la fin
    expect(porte("h1").charniere).toBe("a");
    expect(porte("h2").charniere).toBe("b");
  });

  it("coin.poser à côté d'une cuisinière : carrousel de 33 po + remplissage de 3 po, aucun avertissement", () => {
    const s = cuisine([
      { type: "armoireBas", id: "b1", mur: "m-haut", de: 100, a: 200 },
      { type: "cuisiniere", id: "cuis", mur: "m-droite", de: 36, a: 66 },
    ]);
    const r = appliquerOperations(s, [{ op: "coin.poser", mur: "m-haut", murCoin: "m-droite", niveau: "bas", coin: "carrousel", id: "coin" }]);
    const sc = configSceneSchema.parse(r.scene);
    expect(sc.elementsFixes.find((m) => m.id === "coin")).toMatchObject({ coin: "carrousel", longueurCoin: 33 });
    expect(sc.elementsFixes.find((m) => m.id === "coin-remplissage")).toMatchObject({ type: "armoireBas", mur: "m-droite", de: 33, a: 36, sansPortes: true });
    const v = validerScene(sc);
    expect(v.erreurs).toEqual([]);
    expect(v.avertissements.some((a) => /touche « cuis »/.test(a))).toBe(false);
    // sans remplissage : avertissement
    const sans = cuisine([{ type: "armoireBas", id: "b1", mur: "m-haut", de: 100, a: 164 }, { type: "cuisiniere", id: "cuis", mur: "m-droite", de: 36, a: 66 }, { type: "armoireCoin", id: "coin", mur: "m-haut", murCoin: "m-droite", coin: "carrousel" } as Module]);
    expect(validerScene(sans).avertissements.some((a) => /touche « cuis »/.test(a))).toBe(true);
  });

  it("coin.poser du haut : prend la hauteur des hauts voisins", () => {
    const s = cuisine([
      { type: "armoireHaut", id: "h1", mur: "m-haut", de: 140, a: 200, hauteur: "plafond" },
      { type: "armoireHaut", id: "h2", mur: "m-droite", de: 13, a: 60, hauteur: "plafond" },
    ]);
    const sc = configSceneSchema.parse(appliquerOperations(s, [{ op: "coin.poser", niveau: "haut" }]).scene);
    expect(sc.elementsFixes.find((m) => m.type === "armoireCoin")).toMatchObject({ coin: "diagonale", hauteur: "plafond" });
    expect(validerScene(sc).erreurs).toEqual([]);
  });
});

describe("évier : jamais de tiroir dessous", () => {
  const evier: Module = { type: "evier", id: "ev", mur: "m-haut", de: 46, a: 76 };
  it("l'armoire sous l'évier n'a que des portes ; ses voisines gardent leur tiroir", () => {
    const s = cuisine([{ type: "armoireBas", id: "sous", mur: "m-haut", de: 40, a: 80 }, { type: "armoireBas", id: "voisine", mur: "m-haut", de: 80, a: 110 }, evier]);
    const bs = construireBoites(s, null), cles = clesBoites(bs);
    const f = (id: string) => { const b = bs.find((x) => x.module === id && x.k === "caisson")!; return facadesDe(b, cles.get(b)!).map((o) => o.genre); };
    expect(f("sous")).toEqual(["porte", "porte"]);
    expect(f("voisine")).toContain("tiroir");
    expect(validerScene(s).erreurs).toEqual([]);
  });

  it("tiroirs demandés sous l'évier : opération refusée, validation en erreur avec la correction", () => {
    const s = cuisine([{ type: "armoireBas", id: "sous", mur: "m-haut", de: 40, a: 80 }, evier]);
    expect(() => appliquerOperations(s, [{ op: "element.modifier", id: "sous", changements: { tiroirs: 3 } }])).toThrow(/sous l'évier/);
    const brut = cuisine([{ type: "armoireBas", id: "sous", mur: "m-haut", de: 40, a: 80, tiroir: true }, evier]);
    expect(validerScene(brut).erreurs.some((e) => /« sous » est sous l'évier.*retirer « tiroir »/.test(e))).toBe(true);
    const b = construireBoites(brut, null).find((x) => x.module === "sous" && x.k === "caisson")!;
    expect(facadesDe(b, "k").every((o) => o.genre === "porte")).toBe(true);
  });
});

describe("paliers entre armoires du haut : panneau de fin automatique", () => {
  const plan = (extra: Partial<ConfigScene> = {}) => cuisine([
    cuisiniere,
    { type: "armoireHaut", id: "h-gauche", mur: "m-haut", de: 48, a: 60, hauteur: "plafond" },
    hautCuisson(),
    { type: "hotteEncastree", id: "hotte", mur: "m-haut", de: 60, a: 90 } as Module,
    { type: "armoireHaut", id: "h-droite", mur: "m-haut", de: 90, a: 120, hauteur: "plafond" },
  ], extra);

  it("les deux côtés exposés sous l'armoire relevée reçoivent un panneau (54 à 72 po), du style des portes du haut", async () => {
    const { panneauxPaliers, calculerMoulures } = await import("./scene/moulures");
    const s = plan();
    const p = panneauxPaliers(s, completerChoix(s, null));
    expect(p).toHaveLength(2);
    for (const x of p) { expect(x.z0).toBe(54); expect(x.z1).toBe(72); expect(x.style).toBe("shaker"); expect(x.materiau).toBe("armoiresHaut"); }
    expect(p.map((x) => x.o[0]).sort((a, b) => a - b)).toEqual([60, 90]);
    // sans moulures offertes, le moteur les dessine quand même
    expect(calculerMoulures(s, null).pieces.filter((x) => x.genre === "panneauFin")).toHaveLength(2);
    // portes plates → panneau plat
    const plat = plan({ styles: { styleArmoires: { defaut: "plat" } } });
    expect(panneauxPaliers(plat, completerChoix(plat, null))[0].style).toBe("plat");
    // option panneauxFin offerte à « aucun » : elle gouverne
    const aucun = plan({ styles: { panneauxFin: { defaut: "aucun" } } });
    expect(panneauxPaliers(aucun, completerChoix(aucun, null))).toHaveLength(0);
  });

  it("comptés au métré et notés dans la liste de l'ébéniste", async () => {
    const { calculerMetre } = await import("./metre");
    const { listeCaissons } = await import("./caissons-ebeniste");
    const { CATALOGUE_PILOTE } = await import("./materials/catalogue");
    const s = plan();
    expect(calculerMetre(s, null, CATALOGUE_PILOTE).lignes.find((l) => l.cle === "moulures:panneauxFin")?.quantiteNette).toBe(2);
    expect(listeCaissons(s, null, CATALOGUE_PILOTE).notes.some((n) => /Panneaux de fin : 2.*palier/.test(n))).toBe(true);
  });

  it("des hauts alignés : aucun panneau", async () => {
    const { panneauxPaliers } = await import("./scene/moulures");
    const s = cuisine([{ type: "armoireHaut", id: "a", mur: "m-haut", de: 0, a: 30 }, { type: "armoireHaut", id: "b", mur: "m-haut", de: 30, a: 60 }]);
    expect(panneauxPaliers(s, completerChoix(s, null))).toHaveLength(0);
  });
});
