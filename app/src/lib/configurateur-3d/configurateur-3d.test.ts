import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { construireBoites, boitesModule, type Boite } from "./build";
import { soustraireRect, coinsBoite } from "./build/repere";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { choixParDefaut, completerChoix, configSceneSchema, type ConfigScene, type Module, type Mur } from "./scene/schema";
import { validerScene } from "./scene/valider";

const copie = (): ConfigScene => JSON.parse(JSON.stringify(demoCuisine));
const ctx = (murs: Mur[]) => ({ plafond: 96, murs: new Map(murs.map((m) => [m.id, m])), chemin: "test" });
const MUR_HAUT: Mur = { id: "h", de: [0, 0], a: [200, 0], ouvertures: [{ type: "fenetre", debut: 100, largeur: 40, allege: 40, hauteur: 44 }] };
const MUR_DROIT: Mur = { id: "d", de: [200, 0], a: [200, 150] };

describe("format de scène", () => {
  it("la scène Démo est valide, sans erreur", () => {
    const r = validerScene(demoCuisine, { catalogue: CATALOGUE_PILOTE });
    expect(r.erreurs).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("choix par défaut : une variante par zone et un fini par rôle", () => {
    const c = choixParDefaut(configSceneSchema.parse(demoCuisine));
    expect(c.variantes).toEqual({ "mur-frigo": "B", "dessus-comptoir": "aucune", cuisson: "plaque", buffet: "existant" });
    expect(c.finis.armoiresBas).toBe("noir");
  });

  it("completerChoix ignore les zones et variantes inconnues", () => {
    const s = configSceneSchema.parse(demoCuisine);
    const c = completerChoix(s, { variantes: { "mur-frigo": "vin", inconnue: "x", cuisson: "nope" }, finis: { comptoir: "quartz-noir" } });
    expect(c.variantes["mur-frigo"]).toBe("vin");
    expect(c.variantes.cuisson).toBe("plaque");
    expect(c.variantes).not.toHaveProperty("inconnue");
    expect(c.finis.comptoir).toBe("quartz-noir");
  });

  it("erreurs de format lisibles en français, avec le chemin", () => {
    const s = copie() as unknown as { elementsFixes: Record<string, unknown>[] };
    s.elementsFixes[5] = { type: "armoireBas", mur: "m-evier", de: 71 };
    const r = validerScene(s);
    expect(r.ok).toBe(false);
    expect(r.erreurs.join("\n")).toMatch(/elementsFixes\[5\]\.a : champ obligatoire manquant/);
  });

  it("type de module inconnu", () => {
    const s = copie() as unknown as { elementsFixes: Record<string, unknown>[] };
    s.elementsFixes.push({ type: "fusee", x: 0, y: 0, w: 1, d: 1 });
    expect(validerScene(s).erreurs.join()).toMatch(/type de module inconnu/);
  });
});

describe("validation métier", () => {
  it("refuse un objet au-dessus du plafond", () => {
    const s = copie();
    s.elementsFixes.push({ type: "armoireHaut", id: "trop-haut", mur: "m-evier", de: 172, a: 199, z: 70, hauteur: 42 });
    const r = validerScene(s);
    expect(r.ok).toBe(false);
    expect(r.erreurs.join()).toMatch(/trop-haut.*dépasse le plafond/);
  });

  it("refuse un objet sous le plancher, accepte l'escalier qui descend", () => {
    const s = copie();
    s.elementsFixes.push({ type: "boite", id: "trou", x: 10, y: 10, z: -10, w: 5, d: 5, h: 5, materiau: "noir" });
    const r = validerScene(s);
    expect(r.erreurs.some((e) => e.includes("trou") && e.includes("sous le plancher"))).toBe(true);
    expect(r.erreurs.some((e) => e.includes("esc-descend"))).toBe(false);
  });

  it("refuse une ouverture qui déborde de son mur", () => {
    const s = copie();
    s.murs[0].ouvertures!.push({ type: "fenetre", debut: 190, largeur: 40, allege: 40, hauteur: 30 });
    expect(validerScene(s).erreurs.join()).toMatch(/m-evier.*déborde du mur/);
  });

  it("refuse une ouverture au-dessus du plafond (le cas du pilote)", () => {
    const s = copie();
    s.murs[1].ouvertures![0].allege = 30;
    expect(validerScene(s).erreurs.join()).toMatch(/m-frigo.*dépasse le haut du mur/);
  });

  it("refuse deux modules qui se chevauchent", () => {
    const s = copie();
    s.elementsFixes.push({ type: "armoireBas", id: "doublon", mur: "m-evier", de: 110, a: 125 });
    expect(validerScene(s).erreurs.join()).toMatch(/« (doublon|bas-104|bas-119) » et « (doublon|bas-104|bas-119) » se chevauchent/);
  });

  it("vérifie aussi chaque variante (pas seulement le défaut)", () => {
    const s = copie();
    s.zones[2].variantes![1].modules.push({ type: "armoireBas", id: "conflit", mur: "m-evier", de: 80, a: 90 });
    expect(validerScene(s).erreurs.join()).toMatch(/conflit.*cuisson=cuisiniere/);
  });

  it("refuse une variante qui référence un mur inexistant", () => {
    const s = copie();
    s.zones[0].variantes![0].modules.push({ type: "tablettes", id: "x", mur: "m-fantome", de: 0, a: 10 });
    expect(validerScene(s).erreurs.join()).toMatch(/« m-fantome » n'existe pas/);
  });

  it("refuse une variante par défaut inexistante et des id en double", () => {
    const s = copie();
    s.zones[0].defaut = "Z";
    s.murs.push({ ...s.murs[0] });
    const e = validerScene(s).erreurs.join();
    expect(e).toMatch(/variante par défaut « Z »/);
    expect(e).toMatch(/Identifiant de mur en double : « m-evier »/);
  });

  it("refuse un fini absent du catalogue", () => {
    const s = copie();
    s.finis.comptoir!.defaut = "granit-rose";
    expect(validerScene(s, { catalogue: CATALOGUE_PILOTE }).erreurs.join()).toMatch(/granit-rose/);
  });

  it("avertit (sans refuser) pour un dégagement étroit autour de l'îlot", () => {
    const s = copie();
    (s.elementsFixes.find((m) => m.id === "ilot") as Module & { y: number }).y = 40;
    const r = validerScene(s);
    expect(r.ok).toBe(true);
    expect(r.avertissements.join()).toMatch(/Dégagement de 12\.2 po entre « ilot » et « bas-/);
  });

  it("avertit pour un passage de moins de 32 po", () => {
    const s = copie();
    s.murs[1].ouvertures![0].largeur = 28;
    expect(validerScene(s).avertissements.join()).toMatch(/passage étroit \(28 po/);
  });
});

describe("modules et coquille", () => {
  it("armoire du bas le long d'un mur : caisson + comptoir, face vers la pièce", () => {
    const b = boitesModule({ type: "armoireBas", id: "a", mur: "h", de: 10, a: 40 }, ctx([MUR_HAUT]));
    expect(b[0]).toMatchObject({ k: "caisson", x: 10, y: 0, w: 30, d: 26, z: 0, h: 34.5, face: "y+", m: "armoiresBas" });
    expect(b[1]).toMatchObject({ k: "comptoir", z: 34.5, h: 1.5, m: "comptoir" });
  });

  it("mur vertical : la profondeur avance vers l'intérieur (x-)", () => {
    const [c] = boitesModule({ type: "armoireHaut", id: "a", mur: "d", de: 0, a: 33, profondeur: 15, hauteur: "plafond" }, ctx([MUR_DROIT]));
    expect(c).toMatchObject({ x: 185, y: 0, w: 15, d: 33, z: 54, h: 42, face: "x-" });
  });

  it("le dosseret contourne la fenêtre du mur", () => {
    const b = boitesModule({ type: "dosseret", id: "d", mur: "h", de: 0, a: 200 }, ctx([MUR_HAUT]));
    const sousFenetre = b.filter((x) => x.x >= 100 && x.x + x.w <= 140 && !x.sousCadrage);
    expect(sousFenetre.map((x) => [x.z, x.z + x.h]).sort()).toEqual([[36, 40], [86.5, 96]]);
    expect(b.reduce((s, x) => s + x.w * x.h, 0)).toBeCloseTo(200 * 60 - 40 * 44);
    // sous le cadrage (2,5 po : montants et tête) : compté, pas dessiné
    expect(b.filter((x) => x.sousCadrage).reduce((s, x) => s + x.w * x.h, 0)).toBeCloseTo(2 * 2.5 * 46.5 + 40 * 2.5);
  });

  it("soustraireRect découpe sans chevauchement", () => {
    const r = soustraireRect({ a0: 0, a1: 10, b0: 0, b1: 10 }, [{ a0: 2, a1: 4, b0: 2, b1: 4 }, { a0: 6, a1: 8, b0: 0, b1: 12 }]);
    const aire = r.reduce((s, q) => s + (q.a1 - q.a0) * (q.b1 - q.b0), 0);
    expect(aire).toBeCloseTo(100 - 4 - 20);
  });

  it("un mur en biais donne des boîtes tournées dont les coins suivent le mur", () => {
    const s = copie();
    s.zones[3].defaut = "existant";
    const bs = construireBoites(s);
    const angle = bs.filter((b) => b.module === "mur:gm-angle" && b.k === "mur");
    expect(angle.length).toBeGreaterThan(0);
    for (const b of angle) expect(b.rot).toBeCloseTo(Math.PI / 4);
    const coins = angle.flatMap(coinsBoite);
    expect(Math.min(...coins.map((p) => p[0]))).toBeGreaterThan(180);
    expect(Math.max(...coins.map((p) => p[0]))).toBeLessThan(203);
  });

  it("les portes coulissantes retirent le garde-manger fermé", () => {
    const s = copie();
    const avec = construireBoites(s).filter((b) => b.module?.startsWith("mur:gm-"));
    const sans = construireBoites(s, { variantes: { buffet: "coulissant" } }).filter((b) => b.module?.startsWith("mur:gm-"));
    expect(avec.length).toBeGreaterThan(0);
    expect(sans).toEqual([]);
  });

  it("changer de variante change seulement la zone touchée", () => {
    const s = copie();
    const cle = (b: Boite) => JSON.stringify(b);
    const a = construireBoites(s).filter((b) => b.zone !== "mur-frigo").map(cle);
    const b = construireBoites(s, { variantes: { "mur-frigo": "vin" } }).filter((x) => x.zone !== "mur-frigo").map(cle);
    expect(b).toEqual(a);
  });

  it("l'escalier qui descend part sous le plancher, marche par marche", () => {
    const bs = construireBoites(copie()).filter((b) => b.module === "esc-descend");
    expect(bs).toHaveLength(26);
    expect(Math.min(...bs.map((b) => b.z))).toBeCloseTo(-97.5);
    expect(bs.every((b) => b.sousPlancher)).toBe(true);
  });
});

describe("catalogue du pilote", () => {
  it("23 armoires, 10 comptoirs, 14 dosserets, 10 planchers, 6 poignées, 25 couleurs de murs", () => {
    const n = (f: string) => CATALOGUE_PILOTE.filter((x) => x.famille === f).length;
    expect([n("armoires"), n("comptoirs"), n("dosserets"), n("planchers"), n("quincaillerie"), n("peinture")]).toEqual([23, 10, 14, 10, 6, 25]);
  });
  it("clés uniques par famille", () => {
    const cles = CATALOGUE_PILOTE.map((f) => `${f.famille}/${f.cle}`);
    expect(new Set(cles).size).toBe(cles.length);
  });
});

describe("mur d'accent", () => {
  it("un mur « accent » prend le rôle mursAccent ; sans ce rôle, avertissement", () => {
    const s = copie();
    s.murs.find((m) => m.id === "m-frigo")!.accent = true;
    expect(construireBoites(s).filter((b) => b.module === "mur:m-frigo" && b.k === "mur").every((b) => b.m === "mursAccent")).toBe(true);
    expect(validerScene(s).avertissements.join()).toMatch(/sans rôle « mursAccent »/);
    s.finis.mursAccent = { catalogue: "peinture", defaut: "vert-foret" };
    const r = validerScene(s, { catalogue: CATALOGUE_PILOTE });
    expect(r.erreurs).toEqual([]);
    expect(r.avertissements.join()).not.toMatch(/mursAccent/);
  });
});
