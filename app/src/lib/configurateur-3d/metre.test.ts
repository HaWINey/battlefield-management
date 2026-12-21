import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { aireUnion, calculerMetre, pertesValides, PERTES_DEFAUT } from "./metre";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { configSceneSchema, type ConfigScene } from "./scene/schema";

/**
 * Pièce de 120 × 100 po, plafond 96. Mur A (haut) : fenêtre 30 × 40 à 80 po (allège 40), deux armoires du bas de
 * 30 po (0 → 60), dosseret 0 → 60 de 36 po au plafond, armoire du haut 0 → 30 (54 → 96).
 */
function scene(extra: Record<string, unknown> = {}, dosseret: Record<string, unknown> = {}): ConfigScene {
  return configSceneSchema.parse({
    version: 1, unite: "po", plafond: 96,
    pieces: [{ id: "p", nom: "Cuisine", polygone: [[0, 0], [120, 0], [120, 100], [0, 100]] }],
    murs: [
      { id: "A", de: [0, 0], a: [120, 0], ouvertures: [{ type: "fenetre", debut: 80, largeur: 30, allege: 40, hauteur: 40 }] },
      { id: "B", de: [120, 0], a: [120, 100] },
      { id: "C", de: [120, 100], a: [0, 100] },
      { id: "D", de: [0, 100], a: [0, 0] },
    ],
    elementsFixes: [
      { type: "armoireBas", id: "b1", mur: "A", de: 0, a: 30 },
      { type: "armoireBas", id: "b2", mur: "A", de: 30, a: 60 },
      { type: "dosseret", id: "dos", mur: "A", de: 0, a: 60, ...dosseret },
      { type: "armoireHaut", id: "h1", mur: "A", de: 0, a: 30 },
    ],
    zones: [],
    finis: {
      dosseret: { catalogue: "dosserets", defaut: "zellige-blanc-casse" },
      plancher: { catalogue: "planchers", defaut: "chene-pale" },
      comptoir: { catalogue: "comptoirs", defaut: "quartz-blanc-pur" },
      murs: { catalogue: "peinture", defaut: "blanc" },
      armoiresBas: { catalogue: "armoires", defaut: "noir" },
      armoiresHaut: { catalogue: "armoires", defaut: "grege" },
      poignees: { catalogue: "quincaillerie", defaut: "noir-mat" },
    },
    vues: [],
    client: { titre: "Essai" },
    ...extra,
  });
}
const ligne = (m: ReturnType<typeof calculerMetre>, cle: string) => m.lignes.find((l) => l.cle === cle);

describe("métré (G1)", () => {
  it("aire d'une union de rectangles", () => {
    expect(aireUnion([{ a0: 0, a1: 10, b0: 0, b1: 10 }, { a0: 5, a1: 15, b0: 5, b1: 15 }])).toBe(175);
    expect(aireUnion([])).toBe(0);
  });

  it("scène simple : chiffres connus", () => {
    const m = calculerMetre(scene(), null, CATALOGUE_PILOTE);
    // dosseret : 60 × 60 − 30 × 42 derrière l'armoire du haut = 2340 po² = 16,25 pi² ; zellige 10 %
    expect(ligne(m, "dosseret")).toMatchObject({ quantiteNette: 16.3, perte: 10, quantiteCommande: 18, unite: "pi²", fini: { nom: "Zellige blanc cassé" } });
    // plancher : 12 000 − 60 × 26 = 10 440 po² = 72,5 pi² ; bois 8 %
    expect(ligne(m, "plancher")).toMatchObject({ quantiteNette: 72.5, perte: 8, quantiteCommande: 79 });
    // comptoir : 60,5 × (26 + 1,81 de débord devant les portes) = 1682,5 po² (11,7 pi²), 5 pi lin., perte 0
    expect(ligne(m, "comptoir")).toMatchObject({ quantiteNette: 11.7, perte: 0, quantiteCommande: 12 });
    expect(ligne(m, "comptoir-lin")).toMatchObject({ quantiteNette: 5, unite: "pi lin." });
    // peinture : A 11 520 − 1200 (fenêtre) − 5760 (bas + comptoir + dosseret) = 4560 ; B 9600 ; C 11 520 ;
    // D 9600 − 26 × 36 (côté de l'armoire du bas et du comptoir) − 13 × 42 (côté de l'armoire du haut) = 8118 → 234,7 pi²
    expect(ligne(m, "peinture:murs:blanc")).toMatchObject({ quantiteNette: 234.7, perte: 10, quantiteCommande: 259 });
    // façades : 2 bas de 30 po = 2 portes + 2 tiroirs chacun ; haut de 30 po = 2 portes
    expect(m.facades).toMatchObject({ portes: 6, tiroirs: 4, poignees: 10, remplissages: 0 });
    expect(ligne(m, "armoires:bas")).toMatchObject({ quantiteNette: 2, unite: "un.", fini: { nom: "Noir" } });
    expect(ligne(m, "armoires:haut")).toMatchObject({ quantiteNette: 1 });
    expect(ligne(m, "poignees")).toMatchObject({ quantiteNette: 10, quantiteCommande: 10 });
    expect(m.caissons).toEqual([
      { zone: "haut", type: "Haut", largeur: 30, hauteur: 42, profondeur: 13, vitree: false, nombre: 1 },
      { zone: "bas", type: "Bas", largeur: 30, hauteur: 34.5, profondeur: 26, vitree: false, nombre: 2 },
    ]);
    // moulures : plinthes 60 + 100 + 120 + 74 (D coupé par le côté de l'armoire) = 354 ;
    // cadrage de la fenêtre 2 × 42,5 + 35 + 35 (rebord) = 155 → 509 po
    expect(ligne(m, "moulures")).toMatchObject({ quantiteNette: 42.4, perte: 10, quantiteCommande: 47 });
  });

  it("hauteur du dosseret choisie : jusqu'au plafond (moins l'armoire du haut) ou d'origine", () => {
    const s = scene({ styles: { hauteurDosseret: { defaut: "origine" } } }, { z1: 54 });
    expect(ligne(calculerMetre(s, null, CATALOGUE_PILOTE), "dosseret")?.quantiteNette).toBe(7.5); // 60 × 18
    expect(ligne(calculerMetre(s, { styles: { hauteurDosseret: "plafond" } }, CATALOGUE_PILOTE), "dosseret")?.quantiteNette).toBe(16.3);
  });

  it("pose en chevrons : perte de 15 % ; prise encastrée : aucune poignée", () => {
    const s = scene({ styles: { poseDosseret: { defaut: "chevrons" }, formePoignees: { defaut: "encastree" } }, finis: { ...scene().finis, dosseret: { catalogue: "dosserets", defaut: "metro-blanc-3-x-6" } } });
    const m = calculerMetre(s, null, CATALOGUE_PILOTE);
    expect(ligne(m, "dosseret")).toMatchObject({ perte: 15, quantiteCommande: 19, clePerte: "poseComplexe" });
    expect(ligne(m, "poignees")).toBeUndefined();
    expect(m.facades.poignees).toBe(0);
  });

  it("pertes de l'entreprise : surcharge valide, valeurs invalides ignorées", () => {
    expect(pertesValides({ ceramique: 12, plancher: "x", peinture: 99 })).toEqual({ ...PERTES_DEFAUT, ceramique: 12 });
    expect(pertesValides("{\"comptoir\":5}")).toEqual({ ...PERTES_DEFAUT, comptoir: 5 });
    const m = calculerMetre(scene(), null, CATALOGUE_PILOTE, { ceramique: 20 });
    expect(ligne(m, "dosseret")).toMatchObject({ perte: 20, quantiteCommande: 20 });
  });

  it("pièce de contexte : sa vanité et ses murs ne comptent pas", () => {
    const base = scene();
    const s = configSceneSchema.parse({
      ...base,
      pieces: [...base.pieces, { id: "sdb", nom: "Salle de bain", contexte: true, polygone: [[0, 104], [60, 104], [60, 160], [0, 160]] }],
      murs: [...base.murs, { id: "S", de: [60, 160], a: [0, 160] }],
      elementsFixes: [...base.elementsFixes, { type: "vanite", id: "v", x: 10, y: 130, w: 30, d: 22, face: "y-" }],
    });
    const m = calculerMetre(s, null, CATALOGUE_PILOTE);
    expect(ligne(m, "comptoir")?.quantiteNette).toBe(11.7);
    expect(ligne(m, "plancher")?.quantiteNette).toBe(72.5);
    expect(m.murs.map((w) => w.id)).toEqual(["A", "B", "C", "D"]);
  });

  it("cuisine Démo : chiffres recoupés à la main", () => {
    const m = calculerMetre(configSceneSchema.parse(demoCuisine), null, CATALOGUE_PILOTE);
    // dosseret : mur de l'évier 6348 po² − 630 derrière l'armoire de coin ; mur du frigo 61 × 18 − 26,5 × 18 → 6339 po²
    expect(ligne(m, "dosseret")?.quantiteNette).toBe(44);
    // plancher : 37 100 + 16 898 − 10 715,5 (armoires, îlot et ses panneaux, buffet) = 43 282,5 po²
    expect(ligne(m, "plancher")?.quantiteNette).toBe(300.6);
    // comptoirs : débord de ~1 po devant les portes et 1/2 po aux bouts exposés (build/comptoirs.ts)
    expect(ligne(m, "comptoir")).toMatchObject({ quantiteNette: 57.3, note: "30 pi lin." });
    expect(ligne(m, "comptoir-ilot")).toMatchObject({ quantiteNette: 26.8, note: "7,5 pi lin." });
    // la colonne de 90 po a deux portes empilées (règle « une porte de plus de 80 po n'existe pas »)
    // l'armoire sous l'évier n'a plus de tiroirs (2 de moins)
    expect(m.facades).toMatchObject({ portes: 33, tiroirs: 15, poignees: 48, remplissages: 1 });
    expect(m.murs.find((w) => w.id === "m-evier")?.peinture).toBe(6815.3); // 71 × 96 : le reste est dosseret, fenêtre, armoires
  });
});
