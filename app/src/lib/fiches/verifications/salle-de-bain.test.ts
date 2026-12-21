import { describe, expect, it } from "vitest";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";
import { po } from "./commun";
import { basesPossibles, hauteurPente, verifierSalleDeBain } from "./salle-de-bain";

const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number): MurSaisie => ({ ref, direction, longueur: c(mm) });
const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  murRef: null, position: NON_MESUREE, largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, ...p,
});
/** Salle de bain dont le mur 1 (en haut) fait `largeur` : l'alcôve est toute la largeur de la pièce. */
const sdb = (largeur: number, elements: ElementSaisie[], profondeur = 2400): FicheSaisie => ({
  type: "SALLE_DE_BAIN", nom: "Salle de bain", hauteurPlafond: c(2440),
  murs: [mur("m1", "E", largeur), mur("m2", "S", profondeur), mur("m3", "O", largeur), mur("m4", "N", profondeur)],
  elements,
});
const drain = (ref: string, x: number, y: number) => el({ ref, type: "DRAIN", x: c(x), y: c(y) });

describe("bases de douche", () => {
  it("alcôve de 48 1/2 × 32 po : 48 × 32 de justesse et 32 × 32", () => {
    const b = basesPossibles(1230, 813);
    expect(b.map((x) => `${x.largeurPo}x${x.profondeurPo}`)).toEqual(["48x32", "32x32"]);
    expect(b[0].justesse).toBe(true);
    expect(b[1].justesse).toBe(false);
  });

  it("alcôve de 60 1/4 × 36 po : toutes les bases jusqu'à 60 × 36", () => {
    const b = basesPossibles(po(60.25) + 10, po(36));
    expect(b[0]).toMatchObject({ largeurPo: 60, profondeurPo: 36 });
    expect(b).toHaveLength(9);
  });

  it("dans le rapport : bases possibles, drain centré, pente vers le drain", () => {
    const douche = el({ ref: "d", type: "DOUCHE", murRef: "m1", position: c(0), largeur: c(1219), profondeur: c(813) });
    const r = verifierSalleDeBain(sdb(1230, [douche, drain("dr", 615, 406)]));
    const bases = r.constats.find((x) => x.id === "bases:d")!;
    expect(bases.gravite).toBe("ok");
    expect(bases.phrase).toMatch(/48 × 32 \(de justesse\), 32 × 32/);
    expect(r.constats.find((x) => x.id === "drain-douche:d")!.gravite).toBe("ok");
    const pente = r.constats.find((x) => x.id === "pente:d")!;
    expect(pente.valeurMm).toBe(15);
    expect(pente.lignes[0]).toMatchObject({ code: "FORME_PENTE_DOUCHE", unite: "pi²", quantite: 10.7 });
  });

  it("drain à 7 1/2 po du centre : à corriger, déplacement proposé ; sans drain : pente supposée au centre", () => {
    const douche = el({ ref: "d", type: "DOUCHE", murRef: "m1", position: c(0), largeur: c(1219), profondeur: c(813) });
    const r = verifierSalleDeBain(sdb(1230, [douche, drain("dr", 800, 406)]));
    const k = r.constats.find((x) => x.id === "drain-douche:d")!;
    expect(k.gravite).toBe("corriger");
    expect(k.lignes[0].code).toBe("MO_DEPLACEMENT_DRAIN");
    const sans = verifierSalleDeBain(sdb(1230, [douche]));
    expect(sans.constats.find((x) => x.id === "pente:d")!.phrase).toMatch(/drain supposé au centre/);
    expect(sans.manquantes.some((m) => m.id === "sdb:drain")).toBe(true);
  });

  it("alcôve trop petite : aucune base, à corriger", () => {
    const douche = el({ ref: "d", type: "DOUCHE", murRef: "m1", position: c(0), largeur: c(780), profondeur: c(780) });
    const k = verifierSalleDeBain(sdb(790, [douche])).constats.find((x) => x.id === "bases:d")!;
    expect(k.gravite).toBe("corriger");
    expect(k.phrase).toMatch(/aucune base standard/);
  });

  it("profondeur de la douche non mesurée : manquante", () => {
    const douche = el({ ref: "d", type: "DOUCHE", murRef: "m1", position: c(0), largeur: c(1219) });
    expect(verifierSalleDeBain(sdb(1230, [douche])).manquantes.some((m) => m.id === "douche:d")).toBe(true);
  });

  it("pente : 1/4 po par pi", () => {
    expect(hauteurPente(po(48))).toBe(po(1));
  });
});

describe("bain de 60 po", () => {
  const bain = el({ ref: "b", type: "BAIN", murRef: "m1", position: c(0), largeur: c(1524), profondeur: c(762) });

  it("alcôve de 60 1/4 po : correct", () => {
    const k = verifierSalleDeBain(sdb(1530, [bain])).constats.find((x) => x.id === "bain60:b")!;
    expect(k.gravite).toBe("ok");
    expect(k.valeurMm).toBe(6);
  });

  it("alcôve de 63 po : jeu à combler, fourrure proposée", () => {
    const k = verifierSalleDeBain(sdb(1600, [bain])).constats.find((x) => x.id === "bain60:b")!;
    expect(k.gravite).toBe("surveiller");
    expect(k.phrase).toMatch(/laisse 3 po de jeu/);
    expect(k.lignes[0]).toMatchObject({ code: "FOURRURES_MUR", quantite: 3, unite: "pi lin." });
  });

  it("alcôve de 59 po : il manque, à corriger", () => {
    const k = verifierSalleDeBain(sdb(1500, [{ ...bain, largeur: c(1500) }])).constats.find((x) => x.id === "bain60:b")!;
    expect(k.gravite).toBe("corriger");
    expect(k.phrase).toMatch(/il manque 1 po pour un bain de 60 po/);
  });
});

describe("toilette et drain", () => {
  const toilette = el({ ref: "t", type: "TOILETTE", murRef: "m1", position: c(300), largeur: c(500), profondeur: c(700) });

  it("raccordement de 12 po : correct ; 10 po : à surveiller ; 16 1/2 po : à corriger", () => {
    const ok = verifierSalleDeBain(sdb(2400, [toilette, drain("dr", 550, 305)], 1500));
    expect(ok.constats.find((x) => x.id === "raccordement:t")!.gravite).toBe("ok");
    const dix = verifierSalleDeBain(sdb(2400, [toilette, drain("dr", 550, 254)], 1500)).constats.find((x) => x.id === "raccordement:t")!;
    expect(dix.gravite).toBe("surveiller");
    expect(dix.phrase).toMatch(/raccordement de 10 po/);
    const loin = verifierSalleDeBain(sdb(2400, [toilette, drain("dr", 550, 420)], 1500)).constats.find((x) => x.id === "raccordement:t")!;
    expect(loin.gravite).toBe("corriger");
    expect(loin.lignes[0].code).toBe("MO_DEPLACEMENT_DRAIN");
  });

  it("position du drain par rapport aux deux murs les plus proches", () => {
    const r = verifierSalleDeBain(sdb(2400, [toilette, drain("dr", 550, 305)], 1500));
    const k = r.constats.find((x) => x.id === "drain:dr")!;
    expect(k.phrase).toMatch(/^Drain à 12 po de Mur 1 et à 21 5\/8 po de Mur 4\.$/);
  });

  it("drain sur un mur : distance au mur dans « profondeur »", () => {
    const d = el({ ref: "dr", type: "DRAIN", murRef: "m1", position: c(520), largeur: c(60), profondeur: c(305) });
    const r = verifierSalleDeBain(sdb(2400, [toilette, d], 1500));
    expect(r.constats.find((x) => x.id === "raccordement:t")!.gravite).toBe("ok");
  });
});
