import { describe, expect, it } from "vitest";
import { NON_MESUREE, type FicheSaisie, type Mesure } from "../types";
import { po } from "./commun";
import {
  DEGAGEMENTS_USUELS, entrerEmplacement, longueurMaxVirage, OBJETS_COURANTS, objetComptoir, passerCouloir, passerPorte, passerVirage,
  portesDeLaFiche, rectangleDansCadre, verdictDeMarge, verifierTrajet, type ObjetAPasser,
} from "./passage";

const objet = (cle: string): ObjetAPasser => OBJETS_COURANTS.find((o) => o.cle === cle)!;
const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });

describe("géométrie de base", () => {
  it("rectangle dans un cadre : de face, puis en diagonale quand il le faut", () => {
    expect(rectangleDansCadre(100, 100, 200, 200).margeMm).toBe(100);
    // Un panneau de 1 100 × 50 n'entre ni de face ni de côté dans un cadre de 1 000 × 600, mais en diagonale oui.
    const r = rectangleDansCadre(1100, 50, 1000, 600);
    expect(r.margeMm).toBeGreaterThan(0);
    expect(r.angle).toBeGreaterThan(5);
    expect(rectangleDansCadre(1100, 50, 1000, 600, false).margeMm).toBeLessThan(0);
  });

  it("virage à 90° : une échelle sans épaisseur suit la formule classique (A^2/3 + B^2/3)^3/2", () => {
    const attendu = Math.pow(Math.pow(914, 2 / 3) * 2, 1.5);
    expect(longueurMaxVirage(914, 914, 0)).toBeCloseTo(attendu, 0);
    // L'épaisseur réduit la longueur permise ; plus large que le couloir : rien ne passe.
    expect(longueurMaxVirage(914, 914, 600)).toBeLessThan(longueurMaxVirage(914, 914, 100));
    expect(longueurMaxVirage(914, 914, 914)).toBe(0);
  });

  it("verdict selon la marge", () => {
    expect(verdictDeMarge(-1)).toBe("non");
    expect(verdictDeMarge(5)).toBe("justesse");
    expect(verdictDeMarge(40)).toBe("oui");
  });
});

describe("par une porte", () => {
  it("frigo de 36 po par une porte de 30 po : non avec la porte, oui en la retirant", () => {
    const frigo = objet("frigo-36");
    const porte = { largeurMm: po(30), hauteurMm: po(80), nom: "la porte d'entrée" };
    const avec = passerPorte(frigo, porte, false);
    expect(avec.verdict).toBe("non");
    expect(avec.phrase).toMatch(/Essayez en retirant la porte/);
    const sans = passerPorte(frigo, porte, true);
    expect(sans.verdict).toBe("oui");
    expect(sans.margeMm).toBe(25); // 30 − 29 po
    expect(sans.facon).toBe("debout, de côté");
  });

  it("un frigo ne se couche pas : une porte de 28 po le bloque même retirée", () => {
    const r = passerPorte(objet("frigo-36"), { largeurMm: po(28), hauteurMm: po(80) }, true);
    expect(r.verdict).toBe("non");
    expect(r.margeMm).toBe(-26);
    expect(r.phrase).toMatch(/il manque 1 po/);
  });

  it("feuille de gypse 4 × 8 par une porte de 32 po : sur la tranche, la longueur dans le sens du déplacement", () => {
    const r = passerPorte(objet("gypse-4x8"), { largeurMm: po(32), hauteurMm: po(80) }, false);
    expect(r.verdict).toBe("oui");
    expect(r.facon).toMatch(/largeur × profondeur/);
  });

  it("bain de 60 × 30 par une porte de 28 po : basculé sur le côté", () => {
    const r = passerPorte(objet("bain-60x30"), { largeurMm: po(28), hauteurMm: po(80) }, true);
    expect(r.verdict).toBe("oui");
    expect(r.facon).toMatch(/basculé/);
  });
});

describe("dans un couloir", () => {
  it("comptoir d'une pièce dans un virage entre deux couloirs de 36 po (plafond 8 pi)", () => {
    const virage = { largeurAvantMm: po(36), largeurApresMm: po(36), plafondMm: po(96) };
    expect(passerVirage(objetComptoir(po(84)), virage).verdict).toBe("oui");
    const dix = passerVirage(objetComptoir(po(120)), virage);
    expect(dix.verdict).toBe("non");
    expect(dix.phrase).toMatch(/ne tourne pas/);
  });

  it("redresser l'objet vers le plafond le fait passer là où, à plat, il bloque", () => {
    const planche: ObjetAPasser = { cle: "p", libelle: "Planche", largeurMm: 2700, profondeurMm: 38, hauteurMm: 100, peutCoucher: true };
    const bas = passerVirage(planche, { largeurAvantMm: 914, largeurApresMm: 914, plafondMm: 1000 });
    expect(bas.verdict).toBe("non");
    const haut = passerVirage(planche, { largeurAvantMm: 914, largeurApresMm: 914, plafondMm: 2438 });
    expect(haut.verdict).not.toBe("non");
    expect(haut.facon).toMatch(/redressé/);
  });

  it("un objet debout plus haut que le plafond ne passe pas", () => {
    const r = passerVirage(objet("frigo-36"), { largeurAvantMm: 1200, largeurApresMm: 1200, plafondMm: po(68) });
    expect(r.verdict).toBe("non");
  });

  it("couloir droit : le frigo de côté dans un couloir de 30 po", () => {
    expect(passerCouloir(objet("frigo-36"), po(30), po(96)).verdict).toBe("oui");
    expect(passerCouloir(objet("frigo-36"), po(28), po(96)).verdict).toBe("non");
  });
});

describe("dans l'emplacement", () => {
  it("frigo de 36 po : dégagements de côté, derrière et dessus compris", () => {
    const frigo = objet("frigo-36");
    expect(entrerEmplacement(frigo, { largeurMm: po(36.25), profondeurMm: null, hauteurMm: null }, DEGAGEMENTS_USUELS.frigo).verdict).toBe("non");
    const juste = entrerEmplacement(frigo, { largeurMm: po(36.75), profondeurMm: po(40), hauteurMm: po(80) }, DEGAGEMENTS_USUELS.frigo);
    expect(juste.verdict).toBe("justesse");
    expect(juste.facon).toBe("en largeur");
    const bas = entrerEmplacement(frigo, { largeurMm: po(40), profondeurMm: po(40), hauteurMm: po(70.5) }, DEGAGEMENTS_USUELS.frigo);
    expect(bas.manque).toBe("en hauteur");
  });
});

describe("trajet complet", () => {
  it("donne le premier point de blocage", () => {
    const frigo = objet("frigo-36");
    const r = verifierTrajet(frigo, [
      { genre: "porte", porte: { largeurMm: po(34), hauteurMm: po(80), nom: "porte d'entrée" }, porteRetiree: false },
      { genre: "virage", virage: { largeurAvantMm: po(36), largeurApresMm: po(36), plafondMm: po(96) } },
      { genre: "porte", porte: { largeurMm: po(28), hauteurMm: po(80), nom: "porte de la cuisine" }, porteRetiree: true },
      { genre: "emplacement", emplacement: { largeurMm: po(37), profondeurMm: null, hauteurMm: null }, degagements: DEGAGEMENTS_USUELS.frigo },
    ]);
    expect(r.verdict).toBe("non");
    expect(r.blocage?.rang).toBe(2);
    expect(r.blocage?.phrase).toMatch(/porte de la cuisine/);
    expect(r.etapes).toHaveLength(4);
  });

  it("sans blocage, le passage le plus serré est signalé quand il est de justesse", () => {
    const r = verifierTrajet(objet("frigo-36"), [
      { genre: "porte", porte: { largeurMm: po(29.25), hauteurMm: po(80) }, porteRetiree: true },
      { genre: "couloir", largeurMm: po(40), plafondMm: null },
    ]);
    expect(r.verdict).toBe("justesse");
    expect(r.blocage?.rang).toBe(0);
  });
});

describe("portes de la fiche", () => {
  it("ne garde que les portes et ouvertures de largeur connue, hauteur supposée sinon", () => {
    const fiche: FicheSaisie = {
      type: "CUISINE", nom: "Cuisine", hauteurPlafond: NON_MESUREE,
      murs: [{ ref: "m1", direction: "E", longueur: c(3000), nom: "Mur du fond" }],
      elements: [
        { ref: "p1", type: "PORTE", murRef: "m1", position: c(100), largeur: c(810), profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE },
        { ref: "p2", type: "PORTE", murRef: "m1", position: c(1500), largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE },
        { ref: "o1", type: "OUVERTURE", nom: "Arche", murRef: null, position: NON_MESUREE, largeur: c(1200), profondeur: NON_MESUREE, hauteur: c(2100), hauteurSol: NON_MESUREE },
      ],
    };
    const p = portesDeLaFiche(fiche);
    expect(p.map((x) => x.ref)).toEqual(["p1", "o1"]);
    expect(p[0]).toMatchObject({ nom: "Porte (Mur du fond)", hauteurMm: po(80), hauteurSupposee: true, cible: "element:p1" });
    expect(p[1]).toMatchObject({ nom: "Arche", hauteurMm: 2100, hauteurSupposee: false });
  });
});
