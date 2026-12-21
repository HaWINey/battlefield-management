import { describe, expect, it } from "vitest";
import { calculerPlan } from "./geometrie";
import { validerFiche } from "./validation";
import { couperCoin, nouvelleDiagonale, retirerBiais } from "./croquis-biais";
import { estFormeLibre } from "./forme";
import { quantitesDepuisReleve } from "@/lib/estimate/releve";
import type { FicheSaisie, MurSaisie } from "./types";

const c = (mm: number) => ({ mm, etat: "CONFIRMEE" as const });
const NM = { mm: null, etat: "NON_MESUREE" as const };
const mur = (ref: string, direction: MurSaisie["direction"], mm: number | null, plus: Partial<MurSaisie> = {}): MurSaisie => ({ ref, direction, longueur: mm === null ? NM : c(mm), ...plus });
const fiche = (murs: MurSaisie[], plus: Partial<FicheSaisie> = {}): FicheSaisie => ({ type: "CUISINE", nom: "Cuisine", hauteurPlafond: c(2440), murs, elements: [], ...plus });

// Rectangle 4000 × 3000 dont le coin sud-est est coupé à 45° sur 1000.
const PAN = Math.round(Math.hypot(1000, 1000));
const panCoupe = () => fiche([mur("a", "E", 4000), mur("b", "S", 2000), mur("x", "S", PAN, { cap: 135 }), mur("c", "O", 3000), mur("d", "N", 3000)]);

describe("pièce de forme libre", () => {
  it("une fiche d'équerre sans diagonale reste calculée comme avant", () => {
    const f = fiche([mur("a", "E", 4000), mur("b", "S", 3000), mur("c", "O", 4000), mur("d", "N", 3000)]);
    expect(estFormeLibre(f)).toBe(false);
    const p = calculerPlan(f);
    expect(p.moteur).toBeUndefined();
    expect(p.murs.map((m) => m.fin)).toEqual([[4000, 0], [4000, 3000], [0, 3000], [0, 0]]);
    expect(validerFiche(f).erreurs).toEqual([]);
  });

  it("pan coupé : plan fermé, mur en biais à 45°, validation sans erreur", () => {
    const f = panCoupe();
    expect(estFormeLibre(f)).toBe(true);
    const p = calculerPlan(f);
    expect(p.moteur).toBeDefined();
    const x = p.murs[2];
    expect(Math.round(x.debut[0])).toBe(4000);
    expect(Math.round(x.debut[1])).toBe(2000);
    expect(Math.abs(x.fin[0] - 3000)).toBeLessThan(3);
    expect(Math.abs(x.fin[1] - 3000)).toBeLessThan(3);
    expect(Math.abs(x.sens[0] + Math.SQRT1_2)).toBeLessThan(0.01);
    expect(validerFiche(f).erreurs).toEqual([]);
  });

  it("pan coupé : surface = rectangle moins le triangle", () => {
    const q = quantitesDepuisReleve(panCoupe()).quantites;
    const attendu = (4000 * 3000 - 500_000) / 92_903.04;
    expect(Math.abs(q.surfacePlancher!.valeur - attendu)).toBeLessThan(0.3);
    expect(q.surfacePlancher!.etat).toBe("MESUREE");
  });

  it("un élément posé sur un mur en biais suit le mur", () => {
    const f = panCoupe();
    f.elements.push({ ref: "e", type: "FENETRE", murRef: "x", position: c(200), largeur: c(800), profondeur: NM, hauteur: NM, hauteurSol: NM });
    const e = calculerPlan(f).elements[0];
    expect(Math.abs(Math.hypot(e.coins[1][0] - e.coins[0][0], e.coins[1][1] - e.coins[0][1]) - 800)).toBeLessThan(1);
  });

  it("diagonale sur une pièce d'équerre : elle passe au moteur et repère une longueur fausse", () => {
    const d = Math.round(Math.hypot(4000, 3000));
    const f = fiche([mur("a", "E", 4000), mur("b", "S", 3000), mur("c", "O", 4100), mur("d", "N", 3000)], {
      controles: [{ ref: "k1", deMurRef: "a", aMurRef: "c", longueur: c(d) }, { ref: "k2", deMurRef: "b", aMurRef: "d", longueur: c(d) }],
    });
    const v = validerFiche(f);
    expect(v.erreurs).toEqual([]);
    expect(v.avertissements.some((a) => a.cible === "mur:c" && /ne concorde pas/.test(a.message))).toBe(true);
  });

  it("couper un coin, puis le remettre", () => {
    const f = fiche([mur("a", "E", 4000), mur("b", "S", 3000), mur("c", "O", 4000), mur("d", "N", 3000)]);
    const dessin = { a: 400, b: 300, c: 400, d: 300 };
    const r = couperCoin(f, dessin, 2, () => "neuf")!;
    expect(r.fiche.murs.map((m) => m.ref)).toEqual(["a", "b", "neuf", "c", "d"]);
    expect(r.fiche.murs[2].cap).toBe(135);
    expect(r.fiche.murs[1].longueur.mm).toBeNull(); // voisins à reprendre
    expect(r.fiche.murs[3].longueur.mm).toBeNull();
    expect(r.fiche.murs[0].longueur.mm).toBe(4000);
    expect(couperCoin(r.fiche, r.dessin, 2, () => "z")).toBeNull(); // coin déjà en biais
    expect(validerFiche(r.fiche).erreurs).toEqual([]);
    const retour = retirerBiais(r.fiche, r.dessin, "neuf")!;
    expect(retour.fiche.murs.map((m) => m.ref)).toEqual(["a", "b", "c", "d"]);
    expect(Math.round(retour.dessin.b)).toBe(300);
  });

  it("diagonale : refuse deux coins voisins et un doublon", () => {
    const f = fiche([mur("a", "E", 4000), mur("b", "S", 3000), mur("c", "O", 4000), mur("d", "N", 3000)]);
    expect(nouvelleDiagonale(f, 0, 1, "k")).toBeNull();
    expect(nouvelleDiagonale(f, 0, 3, "k")).toBeNull();
    const d = nouvelleDiagonale(f, 0, 2, "k")!;
    expect(d).toMatchObject({ deMurRef: "a", aMurRef: "c" });
    expect(nouvelleDiagonale({ ...f, controles: [d] }, 2, 0, "k2")).toBeNull();
  });
});

describe("sortes de murs et quantités", () => {
  const base = () => fiche([mur("a", "E", 4000), mur("b", "S", 3000), mur("c", "O", 4000), mur("d", "N", 3000)]);
  const PI2 = 92_903.04, PI = 304.8;
  it("sans propriété : comme avant (périmètre × plafond)", () => {
    const q = quantitesDepuisReleve(base()).quantites;
    expect(q.surfaceMurs!.valeur).toBeCloseTo((14_000 * 2440) / PI2, 0);
    expect(q.plinthes!.valeur).toBeCloseTo(14_000 / PI, 0);
    expect(q.mursADemolir).toBeUndefined();
  });
  it("limite ouverte : ni mur ni plinthe ; demi-mur : sa hauteur", () => {
    const f = base();
    f.murs[0].genre = "OUVERT";
    f.murs[2].genre = "DEMI";
    f.murs[2].hauteur = c(1000);
    const q = quantitesDepuisReleve(f).quantites;
    expect(q.surfaceMurs!.valeur).toBeCloseTo((6000 * 2440 + 4000 * 1000) / PI2, 0);
    expect(q.plinthes!.valeur).toBeCloseTo(10_000 / PI, 0);
    expect(q.surfaceMurs!.etat).toBe("MESUREE");
  });
  it("demi-mur sans hauteur : 42 po supposés, quantité estimée", () => {
    const f = base();
    f.murs[2].genre = "DEMI";
    expect(quantitesDepuisReleve(f).quantites.surfaceMurs!.etat).toBe("ESTIMEE");
  });
  it("mur à démolir : sorti des murs à finir, compté à part ; porteur signalé", () => {
    const f = base();
    f.murs[1].statut = "A_DEMOLIR";
    f.murs[1].nature = "PORTEUR";
    const q = quantitesDepuisReleve(f).quantites;
    expect(q.surfaceMurs!.valeur).toBeCloseTo((11_000 * 2440) / PI2, 0);
    expect(q.mursADemolir!.valeur).toBeCloseTo(3000 / PI, 1);
    expect(q.mursADemolir!.detail).toMatch(/PORTEUR/);
    expect(validerFiche(f).avertissements.some((a) => /PORTEUR/.test(a.message))).toBe(true);
  });
  it("obstacles et services : acceptés par la validation, posés sur le plan", () => {
    const f = base();
    f.elements.push(
      { ref: "col", type: "COLONNE", murRef: "a", position: c(1000), largeur: c(300), profondeur: c(300), hauteur: NM, hauteurSol: NM },
      { ref: "pr", type: "PRISE", murRef: "b", position: c(500), largeur: NM, profondeur: NM, hauteur: NM, hauteurSol: c(1100) },
    );
    expect(validerFiche(f).erreurs).toEqual([]);
    expect(calculerPlan(f).elements.map((e) => e.ref).sort()).toEqual(["col", "pr"]);
  });
});

describe("murs courbes et plafond en pente", () => {
  const base = () => fiche([mur("a", "E", 4000), mur("b", "S", 3000), mur("c", "O", 4000), mur("d", "N", 3000)]);
  const PI2 = 92_903.04;
  it("demi-cercle : arc = π·R, segment = π·R²/2", async () => {
    const { arcDeMur } = await import("./forme");
    const a = arcDeMur(2000, 1000);
    expect(a.longueurMm).toBeCloseTo(Math.PI * 1000, 0);
    expect(a.aireMm2).toBeCloseTo((Math.PI * 1000 * 1000) / 2, -2);
    expect(arcDeMur(2000, 0)).toEqual({ longueurMm: 2000, aireMm2: 0, rayonMm: null });
  });
  it("mur bombé vers l'extérieur : la pièce gagne le segment ; vers l'intérieur : elle le perd", () => {
    const droit = quantitesDepuisReleve(base()).quantites.surfacePlancher!.valeur;
    const f = base(); f.murs[0].flecheMm = 500;
    const g = base(); g.murs[0].flecheMm = -500;
    const plus = quantitesDepuisReleve(f).quantites, moins = quantitesDepuisReleve(g).quantites;
    expect(plus.surfacePlancher!.valeur).toBeGreaterThan(droit + 10);
    expect(moins.surfacePlancher!.valeur).toBeLessThan(droit - 10);
    expect(plus.surfacePlancher!.valeur - droit).toBeCloseTo(droit - moins.surfacePlancher!.valeur, 0);
    expect(plus.perimetre!.valeur).toBeGreaterThan(quantitesDepuisReleve(base()).quantites.perimetre!.valeur);
    expect(validerFiche(f).erreurs).toEqual([]);
  });
  it("flèche plus grande que la demi-corde : refusée", () => {
    const f = base(); f.murs[0].flecheMm = 2500;
    expect(validerFiche(f).erreurs.some((e) => /flèche/.test(e.message))).toBe(true);
  });
  it("plafond en pente : murs à la hauteur moyenne, plafond estimé", () => {
    const f = base();
    f.hauteurPlafond = c(3000);
    f.plafond = { forme: "PENTE", bas: c(2000) };
    const q = quantitesDepuisReleve(f).quantites;
    expect(q.surfaceMurs!.valeur).toBeCloseTo((14_000 * 2500) / PI2, 0);
    expect(q.surfaceMurs!.etat).toBe("MESUREE");
    expect(q.surfacePlafond!.etat).toBe("ESTIMEE");
    f.plafond = { forme: "PENTE", bas: NM };
    expect(quantitesDepuisReleve(f).quantites.surfaceMurs!.etat).toBe("ESTIMEE");
    f.plafond = { forme: "PENTE", bas: c(3500) };
    expect(validerFiche(f).erreurs.some((e) => /hauteur basse/.test(e.message))).toBe(true);
  });
});
