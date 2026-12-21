import { describe, expect, it } from "vitest";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";
import { verifierDegagements } from "./degagements";

const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number): MurSaisie => ({ ref, direction, longueur: c(mm) });
const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  murRef: null, position: NON_MESUREE, largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, ...p,
});
/** Cuisine 4 000 × 3 600 : mur 1 en haut (y = 0), intérieur vers le sud. */
const cuisine = (elements: ElementSaisie[]): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: c(2440),
  murs: [mur("m1", "E", 4000), mur("m2", "S", 3600), mur("m3", "O", 4000), mur("m4", "N", 3600)],
  elements,
});
const armoires = el({ ref: "a1", type: "ARMOIRE_BASSE", murRef: "m1", position: c(0), largeur: c(2400), profondeur: c(610) });
/** Îlot 1 800 × 600, à 950 mm (37 3/8 po) devant les armoires. */
const ilot = el({ ref: "i1", type: "ILOT", x: c(1000), y: c(1560), largeur: c(1800), profondeur: c(600) });

describe("passage devant l'îlot", () => {
  it("37 3/8 po entre l'îlot et les armoires : à surveiller (repère 42 po, minimum 36 po)", () => {
    const r = verifierDegagements(cuisine([armoires, ilot]));
    const k = r.constats.find((x) => x.id === "passage-ilot:i1")!;
    expect(k.gravite).toBe("surveiller");
    expect(k.valeurMm).toBe(950);
    expect(k.phrase).toMatch(/armoire basse/);
    expect(k.phrase).toMatch(/repère : 42 po, minimum 36 po/);
    expect(k.lignes).toEqual([]);
  });

  it("sous 36 po : à corriger ; à 44 po : correct", () => {
    const serre = verifierDegagements(cuisine([armoires, { ...ilot, y: c(1400) }])).constats.find((x) => x.id === "passage-ilot:i1")!;
    expect(serre.gravite).toBe("corriger");
    expect(serre.valeurMm).toBe(790);
    const large = verifierDegagements(cuisine([armoires, { ...ilot, x: c(1100), y: c(1730) }])).constats.find((x) => x.id === "passage-ilot:i1")!;
    expect(large.gravite).toBe("ok");
  });

  it("un îlot dont la place n'est pas mesurée n'est pas jugé", () => {
    const r = verifierDegagements(cuisine([armoires, { ...ilot, x: NON_MESUREE, y: NON_MESUREE, murRef: "m3" }]));
    expect(r.constats.some((x) => x.id === "passage-ilot:i1")).toBe(false);
    expect(r.manquantes.some((m) => m.cible === "element:i1")).toBe(true);
  });
});

describe("portes d'électros", () => {
  it("lave-vaisselle face à l'îlot : la porte passe, mais pas la place pour se tenir", () => {
    const lv = el({ ref: "lv", type: "LAVE_VAISSELLE", murRef: "m1", position: c(2400), largeur: c(610), profondeur: c(610) });
    const r = verifierDegagements(cuisine([armoires, lv, ilot]));
    const k = r.constats.find((x) => x.id === "porte-electro:lv")!;
    expect(k.gravite).toBe("surveiller");
    expect(k.phrase).toMatch(/lave-vaisselle/);
  });

  it("frigo de 36 po à deux portes face à un mur proche : la porte frappe", () => {
    const frigo = el({ ref: "f", type: "REFRIGERATEUR", murRef: "m1", position: c(3000), largeur: c(914), profondeur: c(760) });
    const fiche: FicheSaisie = { ...cuisine([frigo]), murs: [mur("m1", "E", 4000), mur("m2", "S", 1100), mur("m3", "O", 4000), mur("m4", "N", 1100)] };
    const k = verifierDegagements(fiche).constats.find((x) => x.id === "porte-electro:f")!;
    expect(k.gravite).toBe("corriger"); // 340 mm devant, porte de 457 mm
    expect(k.phrase).toMatch(/frappe/);
  });
});

describe("portes de la pièce", () => {
  it("largeur : 28 po à surveiller, 26 po à corriger ; débattement gêné par un meuble", () => {
    const porte = el({ ref: "p", type: "PORTE", murRef: "m3", position: c(500), largeur: c(711) });
    const meuble = el({ ref: "g", type: "GARDE_MANGER", murRef: "m2", position: c(2900), largeur: c(600), profondeur: c(610) });
    const r = verifierDegagements(cuisine([porte, meuble]));
    expect(r.constats.find((x) => x.id === "largeur-porte:p")!.gravite).toBe("surveiller");
    const deb = r.constats.find((x) => x.id === "debattement:p")!;
    expect(deb.gravite).toBe("surveiller");
    expect(deb.phrase).toMatch(/garde-manger/);
    // Porte coulissante : pas de débattement.
    expect(verifierDegagements(cuisine([porte, meuble]), { sensPortes: { p: "COULISSANTE" } }).constats.some((x) => x.id === "debattement:p")).toBe(false);
    const etroite = verifierDegagements(cuisine([{ ...porte, largeur: c(660) }]));
    expect(etroite.constats.find((x) => x.id === "largeur-porte:p")!.gravite).toBe("corriger");
  });
});

describe("salle de bain", () => {
  /** Salle de bain 2 400 × 1 500. */
  const sdb = (elements: ElementSaisie[]): FicheSaisie => ({
    type: "SALLE_DE_BAIN", nom: "Salle de bain", hauteurPlafond: c(2440),
    murs: [mur("m1", "E", 2400), mur("m2", "S", 1500), mur("m3", "O", 2400), mur("m4", "N", 1500)],
    elements,
  });

  it("axe de la toilette à 13 3/4 po du mur : à corriger ; à 21 5/8 po : correct ; dégagement devant correct", () => {
    const pres = verifierDegagements(sdb([el({ ref: "t", type: "TOILETTE", murRef: "m1", position: c(100), largeur: c(500), profondeur: c(700) })]));
    const cote = pres.constats.find((x) => x.id === "toilette-cote:t")!;
    expect(cote.gravite).toBe("corriger");
    expect(cote.valeurMm).toBe(350);
    const loin = verifierDegagements(sdb([el({ ref: "t", type: "TOILETTE", murRef: "m1", position: c(300), largeur: c(500), profondeur: c(700) })]));
    expect(loin.constats.find((x) => x.id === "toilette-cote:t")!.gravite).toBe("ok");
    const devant = loin.constats.find((x) => x.id === "devant:t")!;
    expect(devant.gravite).toBe("ok");
    expect(devant.valeurMm).toBe(800);
  });

  it("vanité avec 18 po devant elle : à corriger", () => {
    const fiche: FicheSaisie = { ...sdb([el({ ref: "v", type: "VANITE", murRef: "m1", position: c(1200), largeur: c(914), profondeur: c(560) })]) };
    fiche.murs = [mur("m1", "E", 2400), mur("m2", "S", 1017), mur("m3", "O", 2400), mur("m4", "N", 1017)];
    const k = verifierDegagements(fiche).constats.find((x) => x.id === "devant:v")!;
    expect(k.gravite).toBe("corriger");
    expect(k.phrase).toMatch(/repère : 30 po, minimum 21 po/);
  });
});

describe("triangle de travail", () => {
  const evier = el({ ref: "ev", type: "EVIER", murRef: "m1", position: c(1500), largeur: c(760), profondeur: c(610) });
  const cuisson = el({ ref: "cu", type: "CUISINIERE", murRef: "m2", position: c(1000), largeur: c(760), profondeur: c(660) });
  const frigo = el({ ref: "fr", type: "REFRIGERATEUR", murRef: "m4", position: c(1500), largeur: c(760), profondeur: c(760) });

  it("équilibré : chaque côté entre 4 et 9 pi, total sous 26 pi", () => {
    const k = verifierDegagements(cuisine([evier, cuisson, frigo])).constats.find((x) => x.id === "triangle")!;
    expect(k.gravite).toBe("ok");
    expect(k.details).toHaveLength(4);
  });

  it("un îlot qui coupe un côté : à surveiller", () => {
    const k = verifierDegagements(cuisine([evier, cuisson, frigo, ilot])).constats.find((x) => x.id === "triangle")!;
    expect(k.gravite).toBe("surveiller");
    expect(k.phrase).toMatch(/l'îlot coupe le côté cuisinière – frigo/);
  });

  it("sans cuisinière placée : mesure manquante", () => {
    const r = verifierDegagements(cuisine([evier, frigo]));
    expect(r.constats.some((x) => x.id === "triangle")).toBe(false);
    expect(r.manquantes.find((m) => m.id === "triangle")!.message).toMatch(/La cuisinière : pas encore au plan/);
  });

  it("aucun repère n'est présenté comme une exigence du Code", () => {
    const r = verifierDegagements(cuisine([armoires, evier, cuisson, frigo, ilot]));
    const textes = r.constats.flatMap((x) => [x.phrase, ...x.details]).join(" ");
    expect(textes).not.toMatch(/\bCode\b|conforme|obligatoire/i);
  });
});
