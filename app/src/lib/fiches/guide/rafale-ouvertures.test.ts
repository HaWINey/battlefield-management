import { describe, expect, it } from "vitest";
import type { ElementSaisie } from "../types";
import {
  allerA, annulerEtape, autresOuvertures, changerDepuis, changerSorte, choisirSens, demarrerRafale, detailsOuverture, estTerminee, etapeCourante,
  etapesRafale, passerEtape, peutAjouter, rafaleDepuisElement, recevoirMesure, sorteDeElement, verifierRafale, versElement, type ContexteMur, type EtatRafale,
} from "./rafale-ouvertures";

const suite = (e: EtatRafale, ...mm: number[]) => mm.reduce((x, v) => recevoirMesure(x, v), e);
const MUR: ContexteMur = { longueurMm: 3600, hauteurMm: 2438, autres: [] };

describe("étapes de la rafale selon la sorte", () => {
  it("fenêtre : coin, largeur, hauteur, allège, cadrage", () => {
    expect(etapesRafale("FENETRE").map((e) => e.champ)).toEqual(["distance", "largeur", "hauteur", "allege", "cadrage"]);
  });
  it("porte, porte-patio, arche : pas d'allège ; passe-plat : allège sans cadrage", () => {
    expect(etapesRafale("PORTE").map((e) => e.champ)).toEqual(["distance", "largeur", "hauteur", "cadrage"]);
    expect(etapesRafale("PORTE_PATIO").map((e) => e.champ)).toEqual(["distance", "largeur", "hauteur", "cadrage"]);
    expect(etapesRafale("ARCHE").map((e) => e.champ)).toEqual(["distance", "largeur", "hauteur", "cadrage"]);
    expect(etapesRafale("PASSE_PLAT").map((e) => e.champ)).toEqual(["distance", "largeur", "hauteur", "allege"]);
    expect(etapesRafale("PORTE").find((e) => e.champ === "cadrage")?.facultative).toBe(true);
  });
  it("le libellé dit de quel coin on compte", () => {
    expect(etapesRafale("PORTE", "droite")[0].libelle).toMatch(/droite/);
  });
});

describe("avance toute seule à chaque mesure", () => {
  it("relève une fenêtre complète sans toucher l'écran", () => {
    let e = demarrerRafale("m1", "FENETRE");
    expect(etapeCourante(e)?.champ).toBe("distance");
    e = suite(e, 600, 900, 1200, 914, 89);
    expect(estTerminee(e)).toBe(true);
    expect(etapeCourante(e)).toBeNull();
    expect(e.valeurs).toEqual({ distance: 600, largeur: 900, hauteur: 1200, allege: 914, cadrage: 89 });
    // Une mesure de trop après la fin ne change rien.
    expect(recevoirMesure(e, 5)).toBe(e);
  });

  it("arrondit au mm entier et refuse une valeur négative ou invalide", () => {
    const e = recevoirMesure(demarrerRafale("m1", "PORTE"), 812.6);
    expect(e.valeurs.distance).toBe(813);
    expect(recevoirMesure(e, -4)).toBe(e);
    expect(recevoirMesure(e, Number.NaN)).toBe(e);
  });

  it("annuler revient à l'étape et remet la valeur d'avant", () => {
    let e = suite(demarrerRafale("m1", "PORTE"), 100, 810);
    expect(etapeCourante(e)?.champ).toBe("hauteur");
    e = annulerEtape(e);
    expect(etapeCourante(e)?.champ).toBe("largeur");
    expect(e.valeurs.largeur).toBeUndefined();
    e = annulerEtape(annulerEtape(e));
    expect(e.valeurs).toEqual({});
    expect(e.etape).toBe(0);
  });

  it("annuler une reprise remet l'ancienne valeur", () => {
    let e = suite(demarrerRafale("m1", "PORTE"), 100, 810, 2032);
    e = recevoirMesure(allerA(e, "largeur"), 838);
    expect(e.valeurs.largeur).toBe(838);
    expect(etapeCourante(e)?.champ).toBe("cadrage");
    e = annulerEtape(e);
    expect(e.valeurs.largeur).toBe(810);
  });

  it("passer seulement une étape facultative", () => {
    let e = suite(demarrerRafale("m1", "PORTE"), 100, 810, 2032);
    expect(etapeCourante(e)?.champ).toBe("cadrage");
    e = passerEtape(e);
    expect(estTerminee(e)).toBe(true);
    const debut = demarrerRafale("m1", "PORTE");
    expect(passerEtape(debut)).toBe(debut);
  });

  it("une étape obligatoire sautée par « aller à » est redemandée avant la fin", () => {
    let e = allerA(demarrerRafale("m1", "PORTE"), "hauteur");
    e = suite(e, 2032, 70);
    expect(etapeCourante(e)?.champ).toBe("distance");
    e = suite(e, 100);
    expect(etapeCourante(e)?.champ).toBe("largeur");
  });

  it("changer de sorte garde ce qui sert encore", () => {
    let e = suite(demarrerRafale("m1", "FENETRE"), 600, 900, 1200, 914);
    e = changerSorte(e, "PORTE");
    expect(e.valeurs).toEqual({ distance: 600, largeur: 900, hauteur: 1200 });
    expect(etapeCourante(e)?.champ).toBe("cadrage");
    expect(e.sens).toBeNull();
    e = changerSorte(choisirSens(e, "GAUCHE_TIRANT"), "FENETRE");
    expect(e.sens).toBe("AUCUN");
    expect(etapeCourante(e)?.champ).toBe("allege");
  });

  it("changer de coin efface la distance", () => {
    const e = changerDepuis(suite(demarrerRafale("m1", "PORTE"), 600, 810), "droite");
    expect(e.valeurs).toEqual({ largeur: 810 });
    expect(etapeCourante(e)?.champ).toBe("distance");
  });
});

describe("cohérence", () => {
  it("ça dépasse le mur", () => {
    const e = suite(demarrerRafale("m1", "FENETRE"), 3000, 900);
    expect(verifierRafale(e, MUR).some((p) => p.gravite === "erreur" && /dépasse le mur de 300/.test(p.message))).toBe(true);
  });
  it("depuis la droite : sans longueur du mur, erreur ; avec, la position se calcule", () => {
    const e = suite(demarrerRafale("m1", "PORTE", "droite"), 300, 810, 2032);
    expect(verifierRafale(e, { ...MUR, longueurMm: null }).some((p) => p.gravite === "erreur")).toBe(true);
    expect(versElement(e, "x", null)).toBeNull();
    const el = versElement(choisirSens(e, "DROITE_TIRANT"), "x", 3600)!;
    expect(el.position).toEqual({ mm: 3600 - 300 - 810, etat: "CONFIRMEE" });
  });
  it("chevauche une autre ouverture", () => {
    const e = suite(demarrerRafale("m1", "PORTE"), 1000, 810, 2032);
    const ctx = { ...MUR, autres: [{ ref: "f", libelle: "Fenêtre", debutMm: 1500, finMm: 2400 }] };
    expect(verifierRafale(e, ctx).some((p) => /Chevauche/.test(p.message))).toBe(true);
    // Bord à bord : pas un chevauchement.
    const e2 = suite(demarrerRafale("m1", "PORTE"), 690, 810, 2032);
    expect(verifierRafale(e2, ctx).some((p) => /Chevauche/.test(p.message))).toBe(false);
  });
  it("allège + hauteur plus haut que le plafond", () => {
    const e = suite(demarrerRafale("m1", "FENETRE"), 600, 900, 1600, 1000);
    const p = verifierRafale(e, MUR);
    expect(p.find((x) => x.gravite === "erreur")?.champ).toBe("allege");
    expect(peutAjouter(e, MUR)).toBe(false);
  });
  it("valeurs étonnantes = avertissements, sans bloquer", () => {
    const e = choisirSens(suite(demarrerRafale("m1", "PORTE"), 100, 810, 1500), "GAUCHE_TIRANT");
    const p = verifierRafale(e, MUR);
    expect(p.some((x) => x.gravite === "avertissement" && /6 pi/.test(x.message))).toBe(true);
    expect(peutAjouter(e, MUR)).toBe(true);
  });
  it("sens pas choisi : avertissement pour une porte, rien pour une fenêtre", () => {
    expect(verifierRafale(demarrerRafale("m1", "PORTE"), MUR).some((p) => /Sens/.test(p.message))).toBe(true);
    expect(verifierRafale(demarrerRafale("m1", "FENETRE"), MUR).some((p) => /Sens/.test(p.message))).toBe(false);
  });
  it("il manque une mesure obligatoire : on ne peut pas ajouter", () => {
    expect(peutAjouter(suite(demarrerRafale("m1", "FENETRE"), 600, 900, 1200), MUR)).toBe(false);
  });
});

describe("conversion vers l'élément de la fiche", () => {
  it("fenêtre : hauteurSol = allège, cadrage dans la marque", () => {
    const el = versElement(suite(demarrerRafale("m1", "FENETRE"), 600, 900, 1200, 914, 89), "ref1", 3600)!;
    expect(el).toMatchObject({
      ref: "ref1", type: "FENETRE", nom: null, murRef: "m1",
      position: { mm: 600, etat: "CONFIRMEE" }, largeur: { mm: 900, etat: "CONFIRMEE" }, hauteur: { mm: 1200, etat: "CONFIRMEE" },
      hauteurSol: { mm: 914, etat: "CONFIRMEE" }, profondeur: { mm: null, etat: "NON_MESUREE" },
      note: "[guide cadrage=89]",
    });
  });
  it("porte-patio, arche et passe-plat gardent leur sorte (nom + marque)", () => {
    const patio = versElement(choisirSens(suite(demarrerRafale("m1", "PORTE_PATIO"), 100, 1800, 2032), "COULISSANT_DROITE"), "p", 3600)!;
    expect(patio.type).toBe("PORTE");
    expect(patio.nom).toBe("Porte-patio");
    expect(patio.note).toBe("[guide sens=COULISSANT_DROITE; sorte=PORTE_PATIO]");
    expect(sorteDeElement(patio)).toBe("PORTE_PATIO");
    const pp = versElement(suite(demarrerRafale("m1", "PASSE_PLAT"), 100, 900, 600, 1000), "pp", 3600)!;
    expect(pp).toMatchObject({ type: "OUVERTURE", nom: "Passe-plat", hauteurSol: { mm: 1000, etat: "CONFIRMEE" } });
    const arche = versElement(suite(demarrerRafale("m1", "ARCHE"), 100, 1200, 2100), "a", 3600)!;
    expect(arche).toMatchObject({ type: "OUVERTURE", nom: "Arche", hauteurSol: { mm: null, etat: "NON_MESUREE" } });
  });
  it("garde le texte libre d'une note existante", () => {
    const el = versElement(choisirSens(suite(demarrerRafale("m1", "PORTE"), 100, 810, 2032), "GAUCHE_POUSSANT"), "x", 3600, "Seuil abîmé")!;
    expect(el.note).toBe("Seuil abîmé [guide sens=GAUCHE_POUSSANT]");
    expect(detailsOuverture(el)).toEqual({ sens: "GAUCHE_POUSSANT", cadrageMm: null });
  });
  it("aller-retour : un élément repris redonne la même rafale", () => {
    const e = choisirSens(suite(demarrerRafale("m1", "PORTE"), 100, 810, 2032, 70), "DROITE_TIRANT");
    const el = versElement(e, "x", 3600)!;
    const r = rafaleDepuisElement(el)!;
    expect(r.valeurs).toEqual(e.valeurs);
    expect(r.sens).toBe("DROITE_TIRANT");
    expect(estTerminee(r)).toBe(true);
    expect(versElement(r, "x", 3600)).toEqual(el);
  });
  it("élément d'un autre genre ou sans mur : pas de rafale", () => {
    const prise = { ...versElement(suite(demarrerRafale("m1", "PORTE"), 1, 810, 2032), "x", 3600)!, type: "PRISE" as const };
    expect(rafaleDepuisElement(prise)).toBeNull();
    expect(sorteDeElement(prise)).toBeNull();
  });
  it("liste les autres ouvertures du mur, sans celle qu'on reprend", () => {
    const a = versElement(suite(demarrerRafale("m1", "FENETRE"), 600, 900, 1200, 914), "a", 3600)!;
    const b = versElement(suite(demarrerRafale("m1", "ARCHE"), 2000, 900, 2100), "b", 3600)!;
    const c: ElementSaisie = { ...a, ref: "c", murRef: "m2" };
    expect(autresOuvertures([a, b, c], "m1", "a")).toEqual([{ ref: "b", libelle: "Arche", debutMm: 2000, finMm: 2900 }]);
  });
});
