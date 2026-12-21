import { describe, expect, it } from "vitest";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";
import { HYPOTHESES_DEMOLITION_DEFAUT, quantitesDemolition } from "./demolition";

const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number | null, extra: Partial<MurSaisie> = {}): MurSaisie => ({ ref, direction, longueur: mm === null ? NON_MESUREE : c(mm), ...extra });
const el = (ref: string, type: ElementSaisie["type"], murRef: string | null, x: Partial<ElementSaisie> = {}): ElementSaisie => ({
  ref, type, murRef, position: NON_MESUREE, largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, ...x,
});
const base = (x: Partial<FicheSaisie> = {}): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: c(2438),
  murs: [mur("m1", "E", 3048, { statut: "A_DEMOLIR" }), mur("m2", "S", 3000), mur("m3", "O", 3048), mur("m4", "N", 3000)],
  elements: [
    el("porte", "PORTE", "m1", { position: c(100), largeur: c(810), hauteur: c(2032) }),
    el("prise", "PRISE", "m1", { position: c(2000), hauteurSol: c(450) }),
    el("bas", "ARMOIRE_BASSE", "m2", { position: c(0), largeur: c(2438) }),
    el("haut", "ARMOIRE_HAUTE", "m2", { position: c(0) }),
  ],
  ...x,
});
const ligne = (r: ReturnType<typeof quantitesDemolition>, cle: string) => r.lignes.find((l) => l.cle === cle);

describe("quantités de démolition", () => {
  const r = quantitesDemolition(base());

  it("mur à démolir : surface d'une face moins la porte, longueur, rebuts", () => {
    expect(ligne(r, "murs:surface")).toMatchObject({ quantite: 62.3, unite: "pi²", vg3: 1.29, estimee: true, refs: ["m1"] });
    expect(ligne(r, "murs:longueur")).toMatchObject({ quantite: 10, unite: "pi lin.", vg3: 0 });
  });

  it("armoires et comptoirs existants en pi linéaires ; largeur manquante = courante, ligne estimée", () => {
    expect(ligne(r, "armoires:bas")).toMatchObject({ quantite: 8, vg3: 1.2, estimee: false });
    expect(ligne(r, "armoires:haut")).toMatchObject({ quantite: 2, vg3: 0.16, estimee: true });
    expect(ligne(r, "comptoirs")).toMatchObject({ quantite: 8, vg3: 0.24, refs: ["bas"] });
  });

  it("porte dans le mur démoli : à l'unité ; prise : signalée, pas en rebuts", () => {
    expect(ligne(r, "unite:PORTE")).toMatchObject({ quantite: 1, unite: "unité", vg3: 0.3 });
    expect(ligne(r, "unite:PRISE")).toBeUndefined();
    expect(r.manques.some((m) => /Prise électrique dans un mur à démolir/.test(m))).toBe(true);
  });

  it("total et conteneurs", () => {
    expect(r.totalVg3).toBeCloseTo(3.19, 2);
    expect(r.conteneurs).toBe(1);
    expect(r.capaciteConteneurVg3).toBe(20);
    expect(r.estimee).toBe(true);
    expect(quantitesDemolition(base(), { capaciteConteneurVg3: 1 }).conteneurs).toBe(4); // 3,19 / 0,85
  });

  it("hypothèses écrites en clair, et modifiables", () => {
    expect(r.hypotheses.join(" ")).toMatch(/Conteneur de 20 vg³ rempli à 85 %/);
    const r2 = quantitesDemolition(base(), { vg3ParPiLin: { ...HYPOTHESES_DEMOLITION_DEFAUT.vg3ParPiLin, bas: 0.5 } });
    expect(ligne(r2, "armoires:bas")?.vg3).toBe(4);
    // La table par défaut n'est jamais modifiée par un appel.
    expect(HYPOTHESES_DEMOLITION_DEFAUT.vg3ParPiLin.bas).toBe(0.15);
  });

  it("armoires gardées : seules celles marquées « à démolir » (ou dans un mur démoli) comptent", () => {
    const f = base({ elements: [
      el("a1", "ARMOIRE_BASSE", "m2", { largeur: c(1219), note: "à démolir" }),
      el("a2", "ARMOIRE_BASSE", "m3", { largeur: c(1219) }),
      el("a3", "ARMOIRE_HAUTE", "m1", { largeur: c(610) }),
    ] });
    const q = quantitesDemolition(f, { armoiresExistantesADemolir: false });
    expect(ligne(q, "armoires:bas")).toMatchObject({ quantite: 4, refs: ["a1"] });
    expect(ligne(q, "armoires:haut")?.refs).toEqual(["a3"]);
    expect(q.hypotheses[0]).toMatch(/seulement celles marquées/);
  });

  it("éléments marqués « à démolir » à l'unité, groupés par type", () => {
    const f = base({ murs: [mur("m1", "E", 3048), mur("m2", "S", 3000), mur("m3", "O", 3048), mur("m4", "N", 3000)], elements: [
      el("b1", "BAIN", "m1", { note: "[guide demolir=1]" }),
      el("t1", "TOILETTE", "m2", { nom: "Toilette à démolir" }),
      el("t2", "TOILETTE", "m3", { note: "démolition" }),
      el("t3", "TOILETTE", "m4"),
    ] });
    const q = quantitesDemolition(f);
    expect(ligne(q, "unite:BAIN")).toMatchObject({ quantite: 1, vg3: 1 });
    expect(ligne(q, "unite:TOILETTE")).toMatchObject({ quantite: 2, vg3: 0.6, refs: ["t1", "t2"] });
    expect(q.lignes.some((l) => l.cle.startsWith("murs:"))).toBe(false);
  });

  it("mur à démolir pas mesuré : manque listé ; épaisseur mesurée utilisée ; porteur signalé", () => {
    const f = base({ murs: [mur("m1", "E", null, { statut: "A_DEMOLIR" }), mur("m2", "S", 3048, { statut: "A_DEMOLIR", epaisseur: c(152), nature: "PORTEUR" }), mur("m3", "O", 3048), mur("m4", "N", 3000)], elements: [] });
    const q = quantitesDemolition(f);
    expect(q.manques.some((m) => /Longueur du Mur 1/.test(m))).toBe(true);
    expect(q.manques.some((m) => /porteur/i.test(m))).toBe(true);
    // 10 pi × 8 pi = 80 pi² ; × 0,5 pi d'épaisseur × 1,5 / 27 ≈ 2,22 vg³.
    expect(ligne(q, "murs:surface")?.quantite).toBeCloseTo(80, 0);
    expect(ligne(q, "murs:surface")?.vg3).toBeCloseTo(2.22, 1);
  });

  it("rien à démolir : aucune ligne, aucun conteneur", () => {
    const q = quantitesDemolition(base({ murs: [mur("m1", "E", 3000)], elements: [] }), { armoiresExistantesADemolir: false });
    expect(q.lignes).toEqual([]);
    expect(q.totalVg3).toBe(0);
    expect(q.conteneurs).toBe(0);
  });

  it("limite ouverte « à démolir » : pas un mur, pas de surface", () => {
    const q = quantitesDemolition(base({ murs: [mur("m1", "E", 3000, { statut: "A_DEMOLIR", genre: "OUVERT" })], elements: [] }));
    expect(q.lignes).toEqual([]);
  });
});
