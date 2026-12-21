import { describe, expect, it } from "vitest";
import type { ElementSaisie, FicheSaisie, Mesure } from "../types";
import { NON_MESUREE } from "../types";
import { CUISINE } from "../exemples";
import { airePolygone, aireDansRectangle, calepiner, type Pt } from "./calepinage";
import { calculerQuantites, calepinerGypse, confianceDe, PARAMETRES_DEPUIS_QUANTITES, quantitesPourEstimateur, texteQuantite } from "./quantites";
import { optimiserCoupes } from "./liste-coupe";

const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const E = (mm: number): Mesure => ({ mm, etat: "ESTIMEE" });
const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  nom: null, murRef: null, position: NON_MESUREE, coin: null, relation: null, referenceRef: null,
  largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, note: null, ...p,
});
const PI2 = 304.8 * 304.8;

/** Pièce de 4000 × 3000, plafond 2438 (8 pi), une porte sur le mur 1, une fenêtre sur le mur 3 : tout confirmé. */
const CHAMBRE: FicheSaisie = {
  type: "CHAMBRE",
  nom: "Chambre",
  hauteurPlafond: C(2438),
  murs: [
    { ref: "m1", direction: "E", longueur: C(4000) },
    { ref: "m2", direction: "S", longueur: C(3000) },
    { ref: "m3", direction: "O", longueur: C(4000) },
    { ref: "m4", direction: "N", longueur: C(3000) },
  ],
  elements: [
    el({ ref: "p", type: "PORTE", murRef: "m1", position: C(500), largeur: C(810), hauteur: C(2032), hauteurSol: C(0) }),
    el({ ref: "f", type: "FENETRE", murRef: "m3", position: C(1500), largeur: C(1000), hauteur: C(1200), hauteurSol: C(900) }),
  ],
};

describe("calepinage (géométrie)", () => {
  it("aire d'un polygone concave et découpe par un rectangle", () => {
    const L: Pt[] = [[0, 0], [2000, 0], [2000, 1000], [1000, 1000], [1000, 2000], [0, 2000]];
    expect(airePolygone(L)).toBe(3_000_000);
    expect(aireDansRectangle(L, 1000, 1000, 2000, 2000)).toBeCloseTo(0, 6); // l'encoche
    expect(aireDansRectangle(L, 500, 500, 1500, 1500)).toBeCloseTo(750_000, 3);
  });

  it("pièce en L : carreaux entiers seulement quand la grille tombe juste", () => {
    const L: Pt[] = [[0, 0], [2000, 0], [2000, 1000], [1000, 1000], [1000, 2000], [0, 2000]];
    const r = calepiner(L, [], { largeurMm: 500, longueurMm: 500 }, 0, "DROITE", "COIN");
    expect(r).toMatchObject({ entiers: 12, coupes: 0, carreaux: 12, methode: "grille" });
  });

  it("rectangle 4000 × 3000, carreau 300, pose droite au coin : 130 entiers + 10 tiers (deux par carreau)", () => {
    const r = calepiner([[0, 0], [4000, 0], [4000, 3000], [0, 3000]], [], { largeurMm: 300, longueurMm: 300 }, 0, "DROITE", "COIN");
    expect(r.entiers).toBe(130);
    expect(r.coupes).toBe(10);
    expect(r.petitesCoupes).toBe(10);
    expect(r.carreaux).toBe(135);
  });

  it("partir du centre donne des coupes égales des deux côtés ; la pose décalée n'en demande pas moins", () => {
    const zone: Pt[] = [[0, 0], [4000, 0], [4000, 3000], [0, 3000]];
    const centre = calepiner(zone, [], { largeurMm: 300, longueurMm: 300 }, 0, "DROITE", "CENTRE");
    expect(centre.entiers).toBe(117);
    expect(centre.coupes).toBe(48);
    const decalee = calepiner(zone, [], { largeurMm: 300, longueurMm: 600 }, 3, "DECALEE");
    const droite = calepiner(zone, [], { largeurMm: 300, longueurMm: 600 }, 3, "DROITE");
    expect(decalee.carreaux).toBeGreaterThanOrEqual(droite.carreaux - 2);
    expect(decalee.poses).toBeGreaterThan(0);
  });

  it("un trou (bain) retire ses carreaux", () => {
    const zone: Pt[] = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]];
    const trou: Pt[] = [[0, 0], [500, 0], [500, 1000], [0, 1000]];
    const r = calepiner(zone, [trou], { largeurMm: 250, longueurMm: 250 }, 0, "DROITE", "COIN");
    expect(r.entiers).toBe(8);
    expect(r.aireMm2).toBe(500_000);
  });

  it("diagonale : méthode par surface", () => {
    const r = calepiner([[0, 0], [1000, 0], [1000, 1000], [0, 1000]], [], { largeurMm: 250, longueurMm: 250 }, 0, "DIAGONALE");
    expect(r.methode).toBe("surface");
    expect(r.carreaux).toBe(16);
  });
});

describe("gypse", () => {
  it("chambre 4000 × 3000 × 8 pi : 4 × 12 pi, 1 × 8 pi, 4 × 10 pi, chutes réutilisées", () => {
    const g = calepinerGypse([4000, 3000, 4000, 3000].map((l) => ({ longueurMm: l, hauteurMm: 2438 })), { pertePct: 0 });
    expect(g.feuilles).toEqual([{ formatPi: 8, nombre: 1 }, { formatPi: 10, nombre: 4 }, { formatPi: 12, nombre: 4 }]);
    expect(g.total).toBe(9);
    expect(g.chutesReutilisees).toBe(3);
    // La surface achetée couvre toujours les murs.
    const achete = g.feuilles.reduce((s, x) => s + x.nombre * 1219 * x.formatPi * 304.8, 0);
    expect(achete).toBeGreaterThan(14000 * 2438);
  });

  it("pertes sur le total, et dernière rangée en bandes (9 pi de haut)", () => {
    const sans = calepinerGypse([{ longueurMm: 3000, hauteurMm: 2743 }], { pertePct: 0, formatsPi: [10] });
    // 2 rangées pleines de 10 pi + une bande de 305 mm : 3 bandes par feuille → 1 feuille.
    expect(sans.total).toBe(3);
    expect(calepinerGypse([{ longueurMm: 3000, hauteurMm: 2743 }], { pertePct: 10, formatsPi: [10] }).total).toBe(4);
  });
});

describe("calculerQuantites", () => {
  const q = calculerQuantites(CHAMBRE, {
    peinture: { couverturePi2: 350, couches: 2, pertePct: 0 },
    gypse: { pertePct: 0 },
    ceramiquePlancher: { carreau: { largeurMm: 300, longueurMm: 300 }, jointMm: 0, pose: "DROITE", origine: "COIN", piCarresParBoite: 10.76 },
    ceramiqueMur: { carreau: { largeurMm: 100, longueurMm: 100 }, jointMm: 0, pose: "DROITE", origine: "COIN", zones: [{ murRef: "m3", basMm: 0, hautMm: 1500 }] },
  });

  it("murs nets, mur par mur, ouvertures déduites", () => {
    const m1 = q.murs[0];
    expect(m1.longueurMm).toBe(4000);
    expect(m1.hauteurMm).toBe(2438);
    expect(m1.brutPi2).toBeCloseTo((4000 * 2438) / PI2, 1);
    expect(m1.netPi2).toBeCloseTo((4000 * 2438 - 810 * 2032) / PI2, 1);
    expect(m1.plinthesPi).toBeCloseTo(3190 / 304.8, 1);
    expect(q.murs[2].plinthesPi).toBeCloseTo(4000 / 304.8, 1); // une fenêtre ne coupe pas la plinthe
    const net = (14000 * 2438 - 810 * 2032 - 1000 * 1200) / PI2;
    expect(q.totaux.surfaceMursNette!.valeur).toBeCloseTo(net, 0);
    expect(q.totaux.surfaceMursNette!.etat).toBe("MESUREE");
    expect(q.totaux.surfaceMursNette!.confiance).toBe(100);
  });

  it("reprend plancher, plafond et périmètre de l'estimateur", () => {
    expect(q.totaux.surfacePlancher!.valeur).toBeCloseTo(12_000_000 / PI2, 1);
    expect(q.totaux.perimetre!.valeur).toBeCloseTo(14000 / 304.8, 1);
    expect(q.totaux.surfacePlafond!.valeur).toBe(q.totaux.surfacePlancher!.valeur);
  });

  it("cadrages et pièces à couper (plinthes coupées à la porte, onglets aux coins)", () => {
    expect(q.totaux.cadragesPortes!.valeur).toBeCloseTo((2 * (2032 + 64) + 810 + 128) / 304.8, 1);
    expect(q.totaux.cadragesFenetres!.valeur).toBeCloseTo((2 * (1200 + 128) + 2 * (1000 + 128)) / 304.8, 1);
    const plinthes = q.piecesCoupe.filter((p) => p.libelle.startsWith("Plinthe"));
    expect(plinthes.map((p) => [p.longueurMm, p.onglets])).toEqual([[500, 1], [2690, 1], [3000, 2], [4000, 2], [3000, 2]]);
    // La liste de coupe se fait directement depuis ces pièces.
    const coupe = optimiserCoupes(q.piecesCoupe, { traitMm: 3 });
    expect(coupe.erreurs).toEqual([]);
    expect(coupe.barres.length).toBeGreaterThan(0);
  });

  it("peinture en gallons, gypse, céramique de plancher et de mur avec boîtes", () => {
    const net = q.totaux.surfaceMursNette!.valeur;
    expect(q.totaux.peintureMursGallons!.valeur).toBe(Math.ceil((net * 2) / 350));
    expect(q.gypse.total).toBe(9);
    expect(q.ceramiquePlancher!.calepinage.carreaux).toBe(135);
    expect(q.ceramiquePlancher!.carreauxACommander).toBe(Math.ceil(135 * 1.05));
    expect(q.ceramiquePlancher!.carreauxParBoite).toBe(11);
    expect(q.totaux.ceramiquePlancherBoites!.valeur).toBe(Math.ceil(142 / 11));
    // Mur 3 de 0 à 1500 mm, moins la fenêtre de 900 à 1500 (600 de haut dans la zone).
    const cm = q.ceramiqueMur[0];
    expect(cm.calepinage.aireMm2).toBe(4000 * 1500 - 1000 * 600);
    expect(cm.calepinage.entiers).toBe(540); // 40 × 15 − 10 × 6
  });

  it("note de confiance du relevé et confiance qui baisse avec une mesure estimée", () => {
    expect(q.noteReleve).not.toBeNull();
    const estimee = calculerQuantites({ ...CHAMBRE, murs: CHAMBRE.murs.map((m, i) => (i === 1 ? { ...m, longueur: E(3000) } : m)) });
    expect(estimee.totaux.surfaceMursNette!.etat).toBe("ESTIMEE");
    expect(estimee.totaux.surfaceMursNette!.confiance).toBeLessThan(100);
    expect(estimee.murs[1].etat).toBe("ESTIMEE");
    expect(estimee.murs[0].etat).toBe("MESUREE");
  });

  it("plafond non mesuré : valeur par défaut, quantité estimée, manque signalé", () => {
    const r = calculerQuantites({ ...CHAMBRE, hauteurPlafond: NON_MESUREE });
    expect(r.murs[0].hauteurMm).toBe(2440);
    expect(r.totaux.surfaceMursNette!.etat).toBe("ESTIMEE");
    expect(r.manques.join(" ")).toContain("plafond");
  });

  it("démolition : murs à démolir, aménagement existant et rebuts", () => {
    const r = calculerQuantites({ ...CUISINE, hauteurPlafond: C(2438), murs: CUISINE.murs.map((m, i) => (i === 0 ? { ...m, statut: "A_DEMOLIR" as const } : m)) }, { demolition: { amenagement: true, plancher: true } });
    expect(r.totaux.demolitionGypse!.valeur).toBeCloseTo((2 * 1360 * 2438) / PI2, 0);
    expect(r.elementsADemolir.map((x) => x.type)).toEqual(expect.arrayContaining(["EVIER", "GARDE_MANGER", "HOTTE"]));
    expect(r.totaux.rebuts!.etat).toBe("ESTIMEE");
    expect(r.totaux.rebuts!.valeur).toBeGreaterThan(0);
    // Le mur démoli ne se peint pas.
    expect(r.murs[0].finition).toBe(false);
    expect(r.murs[0].netPi2).toBe(0);
  });

  it("cuisine d'acceptation : ouvertures non placées déduites du total, texte lisible", () => {
    const r = calculerQuantites(CUISINE);
    expect(r.totaux.surfaceMursNette!.detail).toContain("non placée");
    expect(texteQuantite(r.totaux.surfaceMursNette!)).toMatch(/^Surface des murs \(nette\) : \d+(,\d)? pi², estimée/);
  });

  it("confianceDe", () => {
    expect(confianceDe({ confirmees: 2, estimees: 2, absentes: 0 })).toBe(75);
    expect(confianceDe({ confirmees: 0, estimees: 0, absentes: 0 })).toBe(0);
  });

  it("pont vers l'estimateur : chaque quantité proposée existe une fois les options données", () => {
    const e = quantitesPourEstimateur(q);
    expect(e.surfaceMursNette).toMatchObject({ unite: "pi²", etat: "MESUREE" });
    expect(e.ceramiqueMurSurface!.valeur).toBeCloseTo((4000 * 1500 - 1000 * 600) / PI2, 1);
    const toutes = calculerQuantites({ ...CHAMBRE, murs: CHAMBRE.murs.map((m, i) => (i === 0 ? { ...m, statut: "A_DEMOLIR" as const } : m)) }, {
      demolition: { plancher: true },
      ceramiquePlancher: { carreau: { largeurMm: 300, longueurMm: 300 } },
      ceramiqueMur: { carreau: { largeurMm: 100, longueurMm: 100 }, zones: [{ murRef: "m3" }] },
    });
    const cles = new Set(Object.keys(toutes.totaux));
    for (const carte of Object.values(PARAMETRES_DEPUIS_QUANTITES)) for (const cle of Object.values(carte)) {
      if (cle === "surfaceComptoir") continue; // aucune armoire dans la chambre
      expect(cles.has(cle)).toBe(true);
    }
  });
});
