import { describe, expect, it } from "vitest";
import {
  COUT_REEL_FRAIS_FIXES_PAR_TYPE,
  FRAIS_FIXES_PAR_TYPE,
  FRAIS_FIXES_REPLI,
  calculerCout,
  coutReelFraisFixesPour,
  explicationFraisFixes,
  fraisFixesPour,
  tauxFraisFixes,
  type EstimationDetail,
} from "./soumission-pricing";
import { normaliser, tauxPourOption } from "./soumission-estimate";
import { reelDepuis, typeDuChantier } from "./prevu-reel";

const somme = (postes: { parJour: number }[]) => postes.reduce((s, p) => s + p.parJour, 0);
const detail = (fraisFixesParJour?: number): EstimationDetail => ({
  mainOeuvre: { employes: 2, jours: 3, heuresParJour: 8 },
  equipement: [],
  materiaux: [],
  ...(fraisFixesParJour === undefined ? {} : { fraisFixesParJour }),
});

describe("taux d'estimation par type (décision d'Jean, 2026-11-06)", () => {
  it("extérieur : camion 250 + terrain 162 + trailer 40 + admin 250 = 702 $/jour", () => {
    expect(FRAIS_FIXES_PAR_TYPE.EXTERIEUR.map((p) => p.parJour)).toEqual([250, 162, 40, 250]);
    expect(fraisFixesPour("EXTERIEUR").total).toBe(702);
    expect(fraisFixesPour(null).total).toBe(702); // NULL en base = extérieur
  });
  it("rénovation intérieure : camion 250 + admin 100 = 350 $/jour (ni terrain ni trailer)", () => {
    expect(FRAIS_FIXES_PAR_TYPE.RENOVATION_INTERIEURE.map((p) => [p.nom.split(" (")[0], p.parJour])).toEqual([
      ["Camion", 250],
      ["Admin", 100],
    ]);
    expect(fraisFixesPour("RENOVATION_INTERIEURE").total).toBe(350);
  });
  it("ÉCHOUE si quelqu'un remet un taux unique pour les deux types", () => {
    expect(fraisFixesPour("RENOVATION_INTERIEURE").total).not.toBe(fraisFixesPour("EXTERIEUR").total);
    expect(Object.keys(FRAIS_FIXES_PAR_TYPE).sort()).toEqual(["EXTERIEUR", "RENOVATION_INTERIEURE"]);
  });
});

describe("repli : un brouillon existant ne change jamais de prix tout seul", () => {
  it("option sans taux écrit → 702 $/jour, quel que soit le type", () => {
    expect(FRAIS_FIXES_REPLI).toBe(702);
    expect(tauxFraisFixes(detail())).toBe(702);
    expect(calculerCout(detail()).coutFraisFixes).toBe(3 * 702);
  });
  it("option avec taux écrit → ce taux (350, ou 200 saisi à la main)", () => {
    expect(calculerCout(detail(350)).coutFraisFixes).toBe(3 * 350);
    expect(calculerCout(detail(200)).coutFraisFixes).toBe(3 * 200);
  });
});

describe("coût RÉEL (Prévu vs réel) ≠ taux d'estimation, exprès", () => {
  it("rénovation : coût réel 500 $ (camion 250 + admin 250) ; extérieur : 702 $ des deux côtés", () => {
    expect(coutReelFraisFixesPour("RENOVATION_INTERIEURE").total).toBe(500);
    expect(COUT_REEL_FRAIS_FIXES_PAR_TYPE.RENOVATION_INTERIEURE.map((p) => p.parJour)).toEqual([250, 250]);
    expect(coutReelFraisFixesPour("EXTERIEUR").total).toBe(702);
    expect(somme(COUT_REEL_FRAIS_FIXES_PAR_TYPE.EXTERIEUR)).toBe(fraisFixesPour("EXTERIEUR").total);
  });
  it("ÉCHOUE si quelqu'un aligne le coût réel de la rénovation sur son taux d'estimation", () => {
    expect(coutReelFraisFixesPour("RENOVATION_INTERIEURE").total - fraisFixesPour("RENOVATION_INTERIEURE").total).toBe(150);
  });
  it("le réel compte le coût réel par jour pointé (2 jours de rénovation = 1 000 $)", () => {
    const pointages = [
      { resourceId: "a", clockIn: new Date("2026-11-03T13:00:00Z"), heures: 8 },
      { resourceId: "a", clockIn: new Date("2026-11-04T13:00:00Z"), heures: 8 },
    ];
    expect(reelDepuis(pointages, [], 500).fraisFixes).toBe(1000);
    expect(reelDepuis(pointages, []).fraisFixes).toBe(1404); // défaut historique : 702
  });
  it("type du chantier : soumission d'abord, sinon mots du projet, sinon extérieur", () => {
    expect(typeDuChantier("RENOVATION_INTERIEURE", "pavé")).toEqual({ type: "RENOVATION_INTERIEURE", source: "soumission" });
    expect(typeDuChantier(null, "Rénovation cuisine")).toEqual({ type: "RENOVATION_INTERIEURE", source: "mots du projet" });
    expect(typeDuChantier(null, "Redressement de pavé")).toEqual({ type: "EXTERIEUR", source: "mots du projet" });
    expect(typeDuChantier(null, "Divers")).toEqual({ type: "EXTERIEUR", source: "défaut" });
  });
});

describe("le taux est ÉCRIT dans l'option à l'estimation, jamais choisi par l'IA", () => {
  const reponseIa = (n: number) => ({
    options: Array.from({ length: n }, (_, i) => ({
      numero: i + 1,
      titre: `Option ${i + 1}`,
      mainOeuvre: { employes: 2, jours: 3, heuresParJour: 8 },
      fraisFixesParJour: 9999, // l'IA ne choisit jamais le taux
    })),
  });
  it("nouvelle estimation : 350 en rénovation, 702 à l'extérieur", () => {
    const reno = normaliser(reponseIa(2), 1.25, 1, [], (n) => tauxPourOption("RENOVATION_INTERIEURE", n));
    expect(reno.details.map((d) => d.fraisFixesParJour)).toEqual([350, 350]);
    const ext = normaliser(reponseIa(1), 1.25, 1, [], (n) => tauxPourOption("EXTERIEUR", n));
    expect(ext.details.map((d) => d.fraisFixesParJour)).toEqual([702]);
  });
  it("modification par l'IA : taux d'avant reporté (même absent) ; option ajoutée = taux du type", () => {
    const avant = new Map<number, number | undefined>([[1, undefined], [2, 200]]);
    const r = normaliser(reponseIa(3), 1.25, 1, [], (n) => tauxPourOption("RENOVATION_INTERIEURE", n, avant));
    expect(r.details[0]).not.toHaveProperty("fraisFixesParJour"); // brouillon d'avant : reste au repli 702
    expect(r.details[1].fraisFixesParJour).toBe(200);
    expect(r.details[2].fraisFixesParJour).toBe(350);
    expect(calculerCout(r.details[0]).coutFraisFixes).toBe(3 * 702);
  });
});

describe("explication affichée sous la case « Frais fixes »", () => {
  it("taux du type, détail par poste", () => {
    const e = explicationFraisFixes(detail(350), "RENOVATION_INTERIEURE");
    expect(e).toMatchObject({ taux: 350, origine: "type" });
    expect(e.texte).toBe("Camion 250 $ + Admin 100 $ = 350 $/jour (rénovation intérieure)");
  });
  it("brouillon d'avant : dit que 702 est gardé", () => {
    const e = explicationFraisFixes(detail(), "RENOVATION_INTERIEURE");
    expect(e).toMatchObject({ taux: 702, origine: "repli" });
    expect(e.texte).toMatch(/^Taux d'avant le 6 novembre 2026 : 702 \$\/jour, gardé pour ce brouillon/);
  });
  it("taux saisi à la main", () => {
    expect(explicationFraisFixes(detail(200), "RENOVATION_INTERIEURE")).toMatchObject({ taux: 200, origine: "manuel" });
  });
});
