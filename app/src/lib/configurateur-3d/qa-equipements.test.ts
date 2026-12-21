/**
 * Tournée de vérification visuelle des ÉQUIPEMENTS (2026-12-05) : ce qui se vérifie sans image.
 *  - four mural (colonne à niche) : un vrai électro qui s'ouvre (porte basculante) ;
 *  - bonde de l'évier : ronde ;
 *  - robinet trop haut sous une armoire du haut : refusé par la règle de dégagement.
 */
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { construireGadget3d } from "./rendu/gadgets3d";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites } from "./build";
import { appliquerOperations } from "./scene/operations";
import { choixParDefaut, configSceneSchema, type ConfigScene, type Module } from "./scene/schema";
import { raisonInterdit, valeursInterdites } from "./scene/regles";
import { ouvrantsElectro } from "./rendu/ouvrants";
import { blocRemplace } from "./rendu/modeles";
import { gabaritIntegre } from "./gabarits";

function cuisine(mods: Module[]): ConfigScene {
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
  });
}

describe("four mural dans une colonne", () => {
  it("le four est un électro qui s'ouvre ; vitre, porte et poignée suivent la porte, le bandeau reste", () => {
    for (const electro of ["four", "fourMicro"] as const) {
      const bs = construireBoites(cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 0, a: 30, hauteur: "plafond", electro } as Module]), null).filter((b) => b.module === "c");
      const fours = bs.filter((b) => b.k === "electro" && b.electro?.genre === "four");
      expect(fours).toHaveLength(1);
      const four = fours[0];
      const o = ouvrantsElectro(four, "c#x");
      expect(o).toHaveLength(1);
      expect(o[0].genre).toBe("abattant");
      // la porte (pièces rapportées) couvre la hauteur de l'ouvrant
      const porte = bs.filter((b) => b.pieceElectro === "porte");
      expect(porte.length).toBeGreaterThanOrEqual(3);
      for (const p of porte) {
        expect(p.z).toBeGreaterThanOrEqual(o[0].z0 - 0.01);
        expect(p.z + p.h).toBeLessThanOrEqual(o[0].z1 + 0.01);
      }
      // le corps du four ne dépasse pas devant la porte (sinon la porte ouverte laisse une façade pleine)
      const devant = Math.max(...porte.map((p) => p.y + p.d));
      expect(four.y + four.d).toBeLessThan(devant);
    }
  });
  it("le micro-ondes seul reste un bloc fixe (pas d'électro ouvrant)", () => {
    const bs = construireBoites(cuisine([{ type: "colonne", id: "c", mur: "m-haut", de: 0, a: 30, hauteur: "plafond", electro: "microOndes" } as Module]), null).filter((b) => b.module === "c");
    expect(bs.some((b) => b.k === "electro")).toBe(false);
  });
});

describe("évier : bonde ronde", () => {
  it("chaque cuve a une crépine en cylindre vertical", () => {
    const s = cuisine([{ type: "armoireBas", id: "b", mur: "m-haut", de: 50, a: 86 } as Module, { type: "evier", id: "e", mur: "m-haut", de: 50, a: 86 } as Module]);
    const bondes = construireBoites(s, null).filter((b) => b.module === "e" && b.forme === "cylindre" && b.axe === "z");
    expect(bondes.length).toBeGreaterThanOrEqual(2);
    for (const b of bondes) expect(Math.abs(b.w - b.d)).toBeLessThan(0.01);
  });
});

describe("robinet sous une armoire du haut", () => {
  it("le robinet commercial (24 po) est refusé sous un haut à 18 po du comptoir ; le col de cygne passe", () => {
    const r = appliquerOperations(demoCuisine as unknown as ConfigScene, [
      { op: "element.ajouter", element: { id: "haut-evier", type: "armoireHaut", mur: "m-evier", de: 131, a: 164 } },
      { op: "style.offrir", style: "styleRobinet", defaut: "colDeCygne" },
    ]);
    const scene = configSceneSchema.parse(r.scene);
    const interdits = valeursInterdites(scene, choixParDefaut(scene));
    expect(raisonInterdit(interdits, "style", "styleRobinet", "commercial")).toMatch(/24 po/);
    expect(raisonInterdit(interdits, "style", "styleRobinet", "colDeCygne")).toBeNull();
  });
});

describe("bonde au fini du robinet (demande de l'admin : plus de trou noir)", () => {
  const metauxBonde = (s: ConfigScene, choix: Parameters<typeof construireBoites>[1], module: string) =>
    new Set(construireBoites(s, choix).filter((b) => b.module === module && b.forme === "cylindre" && b.axe === "z" && b.h > 0.025 && b.h < 0.6).map((b) => b.m));
  const avecRobinet = () => configSceneSchema.parse(appliquerOperations(cuisine([{ type: "armoireBas", id: "b", mur: "m-haut", de: 50, a: 86 } as Module, { type: "evier", id: "e", mur: "m-haut", de: 50, a: 86 } as Module]), [{ op: "style.offrir", style: "finiRobinet", defaut: "poignees" }]).scene);
  it("évier : la bonde prend le matériau du robinet choisi (et celui des poignées sans choix)", () => {
    const s = avecRobinet();
    for (const [fini, mat] of [["chrome", "metalChrome"], ["noir", "noirMat"], ["laiton", "metalLaiton"], ["inox", "inox"], ["bronze", "metalBronze"], ["poignees", "poignees"]] as const) {
      const robinet = construireBoites(s, { ...choixParDefaut(s), styles: { finiRobinet: fini } }).find((b) => b.module === "e" && b.robinet);
      expect(robinet?.m).toBe(mat);
      expect([...metauxBonde(s, { ...choixParDefaut(s), styles: { finiRobinet: fini } }, "e")]).toEqual([mat]);
    }
  });
  it("bonde noire : les trous montrent le panier d'inox (elle ne se lit pas comme un trou noir)", () => {
    const s = avecRobinet();
    const petits = construireBoites(s, { ...choixParDefaut(s), styles: { finiRobinet: "noir" } }).filter((b) => b.module === "e" && b.forme === "cylindre" && b.h < 0.025);
    expect(petits.length).toBeGreaterThan(0);
    for (const t of petits) expect(t.m).toBe("inox");
  });
  it("le trou de la bonde reste petit (moins de 1 po de diamètre)", () => {
    const s = avecRobinet();
    const trous = construireBoites(s, null).filter((b) => b.module === "e" && b.m === "noir" && b.forme === "cylindre");
    expect(trous.length).toBeGreaterThan(0);
    for (const t of trous) expect(t.w).toBeLessThan(1);
  });
  it("vasques et bain : la bonde prend le fini de la robinetterie", () => {
    for (const fini of ["chrome", "noir", "laiton"] as const) {
      const mat = { chrome: "metalChrome", noir: "metalNoir", laiton: "metalLaiton" }[fini];
      const sdb = gabaritIntegre("sdb-bain-douche")!;
      const sc = configSceneSchema.parse(sdb);
      const ch = { ...choixParDefaut(sc), styles: { ...choixParDefaut(sc).styles, finiRobinetterie: fini, typeVanite: "double" } };
      const vanite = construireBoites(sc, ch).filter((b) => b.module === "vanite" && b.forme === "cylindre" && b.axe === "z" && b.h > 0.025 && b.h < 0.6 && b.m !== "ceramique");
      expect(vanite.length).toBeGreaterThanOrEqual(4); // collerette + bouchon, 2 vasques
      for (const b of vanite) expect(b.m).toBe(mat);
      const bain = construireBoites(sc, { ...ch, variantes: { ...ch.variantes, "bain-douche": "bain" } }).filter((b) => b.module === "bain" && b.forme === "cylindre" && b.h > 0.025 && b.h < 0.6 && b.m !== "ceramique");
      expect(bain.length).toBeGreaterThanOrEqual(2);
      for (const b of bain) expect(b.m).toBe(mat);
    }
  });
  it("le modèle du robinet ne cache pas la bonde (bloc au fini des poignées sans marque robinet)", () => {
    const pose = { nom: "robinet" as const, pos: { x: 0, y: 0, z: 36 }, rotation: 0, module: "evier", remplace: "robinet" as const };
    expect(blocRemplace({ module: "evier", m: "poignees" }, [pose])).toBe(false);
    expect(blocRemplace({ module: "evier", m: "poignees", robinet: true }, [pose])).toBe(true);
  });
});

describe("gadgets : broyeur, garage à porte relevante, fini des électros", () => {
  const L3 = () => gabaritIntegre("cuisine-l-ilot")!;
  const avec = (ops: unknown[], styles: Record<string, string>, variantes: Record<string, string> = {}) => {
    const sc = configSceneSchema.parse(appliquerOperations(L3(), ops).scene);
    const ch = { ...choixParDefaut(sc), styles: { ...choixParDefaut(sc).styles, ...styles }, variantes: { ...choixParDefaut(sc).variantes, ...variantes } };
    return construireBoites(sc, ch);
  };
  const ctx3d = { materiau: (m: string) => new THREE.MeshStandardMaterial({ name: m }), realiste: false };
  const boites3d = (o: THREE.Object3D) => { o.updateMatrixWorld(true); const out: THREE.Box3[] = []; o.traverse((x) => { if ((x as THREE.Mesh).isMesh) out.push(new THREE.Box3().setFromObject(x)); }); return out; };

  it("le broyeur est tout entier sous le fond de la cuve, sous la bonde de la 1re cuve (simple et double)", () => {
    for (const typeEvier of ["simple", "double"]) {
      const bs = avec([{ op: "style.offrir", style: "broyeur", defaut: "non" }], { broyeur: "oui", typeEvier });
      const b = bs.find((x) => x.gadget?.genre === "broyeur")!;
      expect(b.gadget?.drain).toBeDefined();
      const g3 = construireGadget3d(ctx3d as never, b);
      for (const bx of boites3d(g3.objet)) {
        // rien entre le fond de la cuve (26,65 po) et le comptoir : seul le bouton est posé sur le comptoir (36 po)
        expect(bx.max.y <= 26.65 || bx.min.y >= 35.9).toBe(true);
      }
    }
  });

  it("la porte relevante du garage est au devant du garage, pas contre le fond", () => {
    const bs = avec([{ op: "gadget.poser", type: "garageElectros", dans: "hauts-m-haut", porte: "relevante" }], {}, { "dessus-gauche": "armoires" });
    const b = bs.find((x) => x.gadget?.genre === "garage")!;
    const g = b.gadget!;
    const g3 = construireGadget3d(ctx3d as never, b);
    const porte = g3.ouvrants[0].groupe;
    porte.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(porte).getCenter(new THREE.Vector3());
    const t = (c.x - g.o[0]) * g.n[0] + (c.z - g.o[1]) * g.n[1];
    expect(t).toBeGreaterThan(g.t1 - 1.5);
  });

  it("cellier et tiroir chauffant prennent le fini des électroménagers", () => {
    const ops = [
      { op: "gadget.poser", type: "refroidisseur", dans: "bas-droite", largeur: 24, cote: "debut" },
      { op: "gadget.poser", type: "tiroirElectro", dans: "bas-droite", largeur: 30, cote: "fin" },
    ];
    for (const [fini, mat] of [["noir", "noirMat"], ["blanc", "blanc"], ["inox", "inox"]] as const) {
      const bs = avec(ops, { finiElectros: fini });
      for (const genre of ["refroidisseur", "tiroirElectro"] as const) {
        const b = bs.find((x) => x.gadget?.genre === genre)!;
        expect(b.m).toBe(mat);
        const noms = new Set<string>();
        construireGadget3d(ctx3d as never, b).objet.traverse((x) => { const m = (x as THREE.Mesh).material as THREE.Material | undefined; if (m?.name) noms.add(m.name); });
        expect(noms.has(mat)).toBe(true);
      }
    }
  });
});
