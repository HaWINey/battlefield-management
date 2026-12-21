import { describe, expect, it } from "vitest";
import { debutEtapeHistorique, etatEtape } from "./regles";

const J = 86_400_000;
const maintenant = new Date("2026-12-10T15:00:00Z");
const ilYa = (j: number) => new Date(maintenant.getTime() - j * J);

describe("temps dans la colonne (tableau des leads)", () => {
  it("gris, puis orange à la moitié du délai, puis rouge", () => {
    const f = (j: number) => etatEtape({ stage: "PROPOSITION_3D", depuis: ilYa(j), rdvAt: null, rappelLe: null }, maintenant);
    expect(f(1).niveau).toBe("ok");
    expect(f(3).niveau).toBe("bientot");
    expect(f(5)).toMatchObject({ niveau: "retard", jours: 5, raison: "5 j dans l'étape" });
  });
  it("RDV : orange s'il approche, rouge s'il est passé", () => {
    const rdv = (dans: number) => etatEtape({ stage: "RDV_BOOKE", depuis: ilYa(4), rdvAt: new Date(maintenant.getTime() + dans * J), rappelLe: null }, maintenant);
    expect(rdv(5).niveau).toBe("ok");
    expect(rdv(1).niveau).toBe("bientot");
    expect(rdv(-2).niveau).toBe("retard");
  });
  it("étape sans délai (gagné) : pas de pastille, en bas du tri", () => {
    expect(etatEtape({ stage: "GAGNE", depuis: ilYa(30), rdvAt: null, rappelLe: null }, maintenant)).toMatchObject({ niveau: null, urgence: -1 });
  });
  it("tri : un rouge passe devant un orange plus vieux", () => {
    const rouge = etatEtape({ stage: "NOUVEAU", depuis: ilYa(1), rdvAt: null, rappelLe: null }, maintenant);
    const orange = etatEtape({ stage: "SOUMISSION", depuis: ilYa(10), rdvAt: null, rappelLe: null }, maintenant);
    expect(rouge.urgence).toBeGreaterThan(orange.urgence);
  });
  it("seuils réglés par l'admin respectés", () => {
    expect(etatEtape({ stage: "PROPOSITION_3D", depuis: ilYa(5), rdvAt: null, rappelLe: null }, maintenant, { PROPOSITION_3D: 10 }).niveau).toBe("bientot");
  });
});

describe("début du temps dans l'étape", () => {
  const cree = new Date("2026-11-01T12:00:00Z");
  it("changement réel → date exacte", () => {
    expect(debutEtapeHistorique([{ de: null, le: new Date("2026-12-02T00:00:00Z") }, { de: "RDV_BOOKE", le: ilYa(2) }], cree, null)).toEqual({ depuis: ilYa(2), estime: false });
  });
  it("lead créé après le début de l'historique, jamais déplacé → date de création, exacte", () => {
    const c = ilYa(3);
    expect(debutEtapeHistorique([{ de: null, le: c }], c, null)).toEqual({ depuis: c, estime: false });
  });
  it("lead plus vieux que l'historique → estimé, jamais après le départ de l'historique", () => {
    const depart = new Date("2026-12-02T00:00:00Z");
    expect(debutEtapeHistorique([{ de: null, le: depart }], cree, ilYa(1))).toEqual({ depuis: depart, estime: true });
    expect(debutEtapeHistorique([{ de: null, le: depart }], cree, new Date("2026-11-20T00:00:00Z"))).toEqual({ depuis: new Date("2026-11-20T00:00:00Z"), estime: true });
  });
});
