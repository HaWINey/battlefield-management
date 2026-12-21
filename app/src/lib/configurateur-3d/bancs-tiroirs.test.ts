import { describe, expect, it } from "vitest";
import { construireBoites, type Boite } from "./build";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { listeCaissons } from "./caissons-ebeniste";
import { appliquerOperations } from "./scene/operations";
import { configSceneSchema, type ConfigScene } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { champsDe } from "./scene/mesures";
import { aTiroir, bancTiroirs, clesBoites, DEMI_JOINT, facadesDe, hauteursBanc, ouvrantsSimples, piecesCaisson, piecesTiroir, repereFace } from "./rendu/ouvrants";

/** Cuisine en L : mur du haut (0,0)→(200,0), mur de droite (200,0)→(200,150), un îlot. */
function cuisine(extra: ConfigScene["elementsFixes"] = []): ConfigScene {
  return configSceneSchema.parse({
    version: 1, unite: "po", plafond: 96,
    pieces: [{ id: "p", nom: "Cuisine", polygone: [[0, 0], [200, 0], [200, 150], [0, 150]] }],
    murs: [
      { id: "m-haut", de: [0, 0], a: [200, 0] }, { id: "m-droite", de: [200, 0], a: [200, 150] },
      { id: "m-bas", de: [200, 150], a: [0, 150] }, { id: "m-gauche", de: [0, 150], a: [0, 0] },
    ],
    elementsFixes: [
      { type: "armoireBas", id: "banc", mur: "m-haut", de: 40, a: 64, tiroirs: 3 },
      { type: "armoireBas", id: "porte", mur: "m-haut", de: 64, a: 100 },
      { type: "ilot", id: "ilot", x: 60, y: 70, w: 60, d: 24, face: "y-", tiroirs: 3 },
      ...extra,
    ],
    zones: [],
    finis: { armoiresBas: { catalogue: "armoires", defaut: "blanc-pur" }, armoiresHaut: { catalogue: "armoires", defaut: "blanc-pur" }, comptoir: { catalogue: "comptoirs", defaut: "quartz-blanc-pur" }, poignees: { catalogue: "quincaillerie", defaut: "noir-mat" } },
    vues: [], client: { titre: "Essai" },
  });
}
const boites = (s: ConfigScene) => construireBoites(s, null);
const caissonDe = (bs: Boite[], id: string) => bs.find((b) => b.module === id && b.k === "caisson")!;

describe("bancs de tiroirs", () => {
  it("hauteurs usuelles : le plus mince en haut, joints compris, toute la façade", () => {
    const h = hauteursBanc(3, 30.375);
    expect(h[0]).toBeLessThan(h[1]);
    expect(h[1]).toBeLessThan(h[2]);
    expect(h.reduce((s, x) => s + x, 0) + 4 * DEMI_JOINT).toBeCloseTo(30.375);
    expect(h[0]).toBeGreaterThan(5.5); expect(h[0]).toBeLessThan(7.5);
    for (const n of [2, 4, 5]) expect(hauteursBanc(n, 30).length).toBe(n);
  });

  it("armoire du bas à 3 tiroirs : 3 tiroirs empilés qui couvrent la façade, aucune porte", () => {
    const bs = boites(cuisine()), cles = clesBoites(bs);
    const b = caissonDe(bs, "banc");
    expect(bancTiroirs(b)).toBe(3);
    expect(aTiroir(b)).toBe(false);
    const f = facadesDe(b, cles.get(b)!);
    expect(f.map((o) => o.genre)).toEqual(["tiroir", "tiroir", "tiroir"]);
    const r = repereFace(b);
    expect(f[0].z1).toBeCloseTo(r.top);
    expect(f[2].z0).toBeCloseTo(r.bas);
    expect(f[0].z0 - f[1].z1).toBeCloseTo(2 * DEMI_JOINT);
    expect(new Set(f.map((o) => o.id)).size).toBe(3);
    // chaque tiroir a sa boîte ; le caisson creux a une traverse sous les deux tiroirs du haut et aucune tablette
    for (const o of f) expect(piecesTiroir(b, o).length).toBe(5);
    expect(piecesCaisson(b).some((p) => p.role === "tablette")).toBe(false);
    // mode simple : les mêmes tiroirs
    expect(ouvrantsSimples(b, "k").map((o) => o.id)).toEqual(facadesDe(b, "k").map((o) => o.id));
    // l'armoire ordinaire ne change pas
    const p = caissonDe(bs, "porte");
    expect(facadesDe(p, "k").map((o) => o.genre)).toEqual(["tiroir", "porte", "tiroir", "porte"]);
  });

  it("îlot de 60 po : 3 colonnes de 3 tiroirs (portes = colonnes)", () => {
    const bs = boites(cuisine());
    const ilot = caissonDe(bs, "ilot");
    expect(facadesDe(ilot, "k").filter((o) => o.genre === "tiroir").length).toBe(9);
    expect(ilot.ilot).toBe(true);
    const deux = boites(cuisine().elementsFixes.length ? configSceneSchema.parse({ ...cuisine(), elementsFixes: cuisine().elementsFixes.map((m) => (m.id === "ilot" ? { ...m, portes: 2 } : m)) }) : cuisine());
    expect(facadesDe(caissonDe(deux, "ilot"), "k").length).toBe(6);
  });

  it("métré, liste de l'ébéniste, mesures et validation", () => {
    const s = cuisine();
    const m = calculerMetre(s, null, CATALOGUE_PILOTE);
    // banc 3 + porte (2 tiroirs + 2 portes) + îlot 9
    expect(m.facades.tiroirs).toBe(14);
    expect(m.facades.portes).toBe(2);
    expect(m.facades.poignees).toBe(16);
    expect(m.caissons.some((c) => /banc de 3 tiroirs/.test(c.type))).toBe(true);
    const l = listeCaissons(s, null, CATALOGUE_PILOTE);
    expect(l.totaux.tiroirs).toBe(14);
    expect(l.caissons.find((c) => /banc de 3 tiroirs/.test(c.type) && c.zone === "ilot")?.tiroirs).toBe(9);
    expect(champsDe(s, null, { genre: "module", id: "banc" }).find((c) => c.cle === "largeur")?.valeur).toBe(24);
    expect(validerScene(s).ok).toBe(true);
    // hors bornes : refusé par le schéma
    expect(validerScene({ ...s, elementsFixes: [{ type: "armoireBas", id: "x", mur: "m-haut", de: 0, a: 20, tiroirs: 7 }] }).ok).toBe(false);
  });
});

describe("coin.poser explicite", () => {
  it("pose un carrousel quand une seule rangée arrive au coin (rien sur l'autre mur)", () => {
    const s = cuisine([{ type: "armoireBas", id: "bas-coin", mur: "m-haut", de: 164, a: 200 }]);
    expect(() => appliquerOperations(s, [{ op: "coin.poser" }])).toThrow(/Aucun coin/);
    const r = appliquerOperations(s, [{ op: "coin.poser", mur: "m-haut", murCoin: "m-droite", niveau: "bas", coin: "carrousel", id: "coin-bas" }]);
    const sc = configSceneSchema.parse(r.scene);
    expect(sc.elementsFixes.some((m) => m.id === "bas-coin")).toBe(false);
    expect(sc.elementsFixes.find((m) => m.id === "coin-bas")).toMatchObject({ type: "armoireCoin", coin: "carrousel", niveau: "bas" });
    expect(validerScene(sc).ok).toBe(true);
  });

  it("refusé si un électro occupe l'emprise sur l'autre mur", () => {
    const s = cuisine([{ type: "armoireBas", id: "bas-coin", mur: "m-haut", de: 164, a: 200 }, { type: "cuisiniere", id: "cuis", mur: "m-droite", de: 20, a: 50 }]);
    expect(() => appliquerOperations(s, [{ op: "coin.poser", mur: "m-haut", murCoin: "m-droite", niveau: "bas", coin: "carrousel" }])).toThrow(/occupe déjà/);
  });
});
