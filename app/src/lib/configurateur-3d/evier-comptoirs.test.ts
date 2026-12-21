import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { construireBoites, type Boite } from "./build";
import { completerChoix, configSceneSchema, type ConfigScene, type Module } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { clesBoites, facadesDe, portesParDefaut, repereFace, TRAVERSE_EVIER } from "./rendu/ouvrants";
import { DEBORD_AVANT, DEBORD_BOUT } from "./build/comptoirs";
import { integresDe, evierDe } from "./scene/equipements";
import { portesShakerV2 } from "./rendu/geometrie";
import { calculerMetre } from "./metre";
import { CATALOGUE_PILOTE } from "./materials/catalogue";

/** Cuisine en L : mur du haut (0,0)→(200,0), mur de droite (200,0)→(200,150). */
function cuisine(mods: Module[], styles?: ConfigScene["styles"]): ConfigScene {
  return configSceneSchema.parse({
    version: 1, unite: "po", plafond: 96,
    pieces: [{ id: "p", nom: "Cuisine", polygone: [[0, 0], [200, 0], [200, 150], [0, 150]] }],
    murs: [
      { id: "m-haut", de: [0, 0], a: [200, 0] }, { id: "m-droite", de: [200, 0], a: [200, 150] },
      { id: "m-bas", de: [200, 150], a: [0, 150] }, { id: "m-gauche", de: [0, 150], a: [0, 0] },
    ],
    elementsFixes: mods, zones: [],
    finis: { armoiresBas: { catalogue: "armoires", defaut: "blanc-pur" }, armoiresHaut: { catalogue: "armoires", defaut: "blanc-pur" }, comptoir: { catalogue: "comptoirs", defaut: "quartz-blanc-pur" }, poignees: { catalogue: "quincaillerie", defaut: "noir-mat" } },
    vues: [], client: { titre: "Essai" }, ...(styles ? { styles } : {}),
  });
}
const de = (bs: Boite[], id: string, k: Boite["k"]) => bs.filter((b) => b.module === id && b.k === k);

describe("évier : toujours une vraie cuve", () => {
  const s = cuisine([{ type: "armoireBas", id: "sous", mur: "m-haut", de: 40, a: 76 }, { type: "evier", id: "ev", mur: "m-haut", de: 43, a: 73 }]);
  it("sans style d'évier offert : cuve simple, sous le comptoir, inox ; comptoir découpé ; caisse abaissée", () => {
    expect(evierDe(s)).toMatchObject({ type: "simple", pose: "sousComptoir", couleur: "inox" });
    const bs = construireBoites(s, null);
    expect(Math.min(...bs.filter((b) => b.module === "ev" && b.m === "inox").map((b) => b.z))).toBeLessThan(28);
    expect(de(bs, "sous", "comptoir").filter((b) => !b.debordComptoir).length).toBeGreaterThan(1);
    const c = de(bs, "sous", "caisson")[0];
    expect(c.h).toBeLessThan(27);
    expect(c.portesHautes).toBe(true);
  });
  it("armoire de l'évier : portes jusqu'à la mince traverse sous le comptoir, aucun tiroir", () => {
    const bs = construireBoites(s, null), cles = clesBoites(bs);
    const c = de(bs, "sous", "caisson")[0];
    const f = facadesDe(c, cles.get(c)!);
    expect(f.every((o) => o.genre === "porte")).toBe(true);
    expect(f[0].z1).toBeCloseTo(34.5 - TRAVERSE_EVIER);
    expect(repereFace(c).top).toBeCloseTo(33);
  });
});

describe("comptoirs : débord comme en vrai", () => {
  it("~1 po devant la face des portes, 1/2 po au bout exposé, au ras contre le mur", () => {
    const s = cuisine([{ type: "armoireBas", id: "b", mur: "m-haut", de: 0, a: 60 }]);
    const cs = de(construireBoites(s, null), "b", "comptoir");
    const x0 = Math.min(...cs.map((c) => c.x)), x1 = Math.max(...cs.map((c) => c.x + c.w)), y1 = Math.max(...cs.map((c) => c.y + c.d));
    expect(x0).toBe(0); // contre le mur de gauche
    expect(x1).toBe(60 + DEBORD_BOUT); // bout exposé
    expect(y1).toBeCloseTo(26 + DEBORD_AVANT);
    expect(DEBORD_AVANT - 0.81).toBeCloseTo(1); // 1 po devant la face des portes (0,06 + 0,75)
  });
  it("coin en L et cuisinière : aucun chevauchement ; métré : surface avec le débord, longueur sans double compte", () => {
    const s = cuisine([
      { type: "armoireBas", id: "a", mur: "m-haut", de: 100, a: 200 },
      { type: "armoireBas", id: "b", mur: "m-droite", de: 26, a: 60 },
      { type: "cuisiniere", id: "c", mur: "m-droite", de: 60, a: 90 },
      { type: "armoireBas", id: "d", mur: "m-droite", de: 90, a: 120 },
    ]);
    expect(validerScene(s).erreurs).toEqual([]);
    const m = calculerMetre(s, null, CATALOGUE_PILOTE);
    const lin = m.lignes.find((l) => l.cle === "comptoir-lin")!.quantiteNette;
    // 100 + 34 + 30 + bouts exposés (1/2 po) ; jamais les bandes de débord en plus
    expect(lin * 12).toBeGreaterThan(164);
    expect(lin * 12).toBeLessThan(166);
  });
});

describe("portes : largeur réaliste, colonnes, charnières", () => {
  it("une porte seule ne dépasse pas 24 po", () => {
    expect(portesParDefaut(18)).toBe(1);
    expect(portesParDefaut(24)).toBe(1);
    expect(portesParDefaut(28)).toBe(2);
    expect(portesParDefaut(60)).toBe(3);
  });
  it("colonne : découpe haut / bas alignée sur le bas des hauts voisins ; seule : 2/3 – 1/3", () => {
    const avec = cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 0, a: 24, hauteur: "plafond" }, { type: "armoireHaut", id: "h", mur: "m-haut", de: 24, a: 60, hauteur: "plafond" }]);
    const b = de(construireBoites(avec, null), "c", "colonne")[0];
    const f = facadesDe(b, "k");
    expect(f[1].z0).toBeCloseTo(54 + 1 / 16);
    const seule = cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 80, a: 104, hauteur: "plafond" }]);
    const g = facadesDe(de(construireBoites(seule, null), "c", "colonne")[0], "k");
    expect(95.875 - g[1].z0).toBeGreaterThan(25);
  });
  it("porte seule contre un mur : charnière du côté du mur", () => {
    const s = cuisine([{ type: "colonne", id: "g", mur: "m-haut", de: 0, a: 20, hauteur: 70 }, { type: "colonne", id: "d", mur: "m-haut", de: 180, a: 200, hauteur: 70 }]);
    const bs = construireBoites(s, null);
    expect(facadesDe(de(bs, "g", "colonne")[0], "k")[0].charniere).toBe("a");
    expect(facadesDe(de(bs, "d", "colonne")[0], "k")[0].charniere).toBe("b");
  });
});

describe("frigo et lave-vaisselle intégrés, chacun à part", () => {
  const mods: Module[] = [{ type: "frigoEncastre", id: "f", mur: "m-haut", de: 0, a: 36 }, { type: "laveVaisselle", id: "lv", mur: "m-haut", de: 36, a: 60 }];
  it("rétrocompatible : sans style, lave-vaisselle habillé et frigo inox ; panneauIntegre = les deux", () => {
    expect(integresDe(cuisine(mods))).toMatchObject({ frigo: false, laveVaisselle: true, fini: null });
    expect(integresDe(cuisine(mods, { finiElectros: { defaut: "panneauIntegre" } }))).toMatchObject({ frigo: true, laveVaisselle: true });
    expect(integresDe(cuisine(mods, { finiElectros: { defaut: "noir" } }))).toMatchObject({ frigo: false, laveVaisselle: false, fini: "noir" });
  });
  it("frigo intégré + lave-vaisselle inox, et l'inverse", () => {
    const st = (f: string, l: string) => cuisine(mods, { finiElectros: { defaut: "inox" }, frigoIntegre: { defaut: f }, laveVaisselleIntegre: { defaut: l } } as ConfigScene["styles"]);
    const a = construireBoites(st("oui", "non"), null);
    expect(de(a, "f", "electro")[0].m).toBe("armoiresHaut");
    expect(de(a, "lv", "lv")[0].facadeElectro).toBe(true);
    const b = construireBoites(st("non", "oui"), null);
    expect(de(b, "f", "electro")[0].m).toBe("inox");
    expect(de(b, "lv", "lv")[0].facadeElectro).toBeFalsy();
    // métré : panneau de lave-vaisselle seulement s'il est habillé
    expect(calculerMetre(st("oui", "non"), null, CATALOGUE_PILOTE).facades.panneauxLaveVaisselle).toBe(0);
    expect(calculerMetre(st("non", "oui"), null, CATALOGUE_PILOTE).facades.panneauxLaveVaisselle).toBe(1);
    // règle : frigo intégré sans frigo encastré = grisé
    expect(validerScene(st("oui", "oui")).erreurs).toEqual([]);
  });
});

describe("prise encastrée : profil en J de la couleur de la façade", () => {
  it("aucune pièce noire ni de la couleur des poignées sur la façade", () => {
    const M = new THREE.MeshStandardMaterial(), N = new THREE.MeshStandardMaterial(), H = new THREE.MeshStandardMaterial();
    const g = new THREE.Group();
    const b = construireBoites(cuisine([{ type: "armoireBas", id: "b", mur: "m-haut", de: 0, a: 30 }]), null).find((x) => x.k === "caisson")!;
    const fs = portesShakerV2({ groupe: g, materiau: (m) => (m === "noir" ? N : m === "poignees" ? H : M), formePoignees: "encastree", cle: "k" }, b);
    for (const f of fs) for (const c of f.groupe.children) expect((c as THREE.Mesh).material).toBe(M);
    expect(fs.some((f) => f.groupe.children.some((c) => c.userData.poignee))).toBe(true);
  });
});
