import { describe, expect, it } from "vitest";
import {
  camionsSansVerification,
  estMomentDuRappel,
  estPremiereSemaineDuMois,
  heureEffectiveRappel,
  lireEnvoyes,
  pointsDeLaSemaine,
} from "./rappel-inspection";

// Repère : décembre 2026 = HNE (UTC−5). Lundi 14 décembre 2026.
const aQuebec = (iso: string) => new Date(iso); // ISO avec décalage explicite

describe("camionsSansVerification", () => {
  const vehicules = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("garde seulement les camions sans vérification de la semaine", () => {
    const inspections = [
      { vehicleId: "a", semaine: "2026-12-14" },
      { vehicleId: "b", semaine: "2026-12-07" }, // semaine passée : ne compte pas
    ];
    expect(camionsSansVerification(vehicules, inspections, "2026-12-14").map((v) => v.id)).toEqual(["b", "c"]);
  });
  it("aucune inspection : tous les camions", () => {
    expect(camionsSansVerification(vehicules, [], "2026-12-14")).toHaveLength(3);
  });
  it("tous faits : liste vide", () => {
    const inspections = vehicules.map((v) => ({ vehicleId: v.id, semaine: "2026-12-14" }));
    expect(camionsSansVerification(vehicules, inspections, "2026-12-14")).toEqual([]);
  });
});

describe("point mensuel seulement la 1re semaine du mois", () => {
  const gabarit = [
    { cle: "huile", libelle: "Huile" },
    { cle: "pneu_de_secours", libelle: "Pneu de secours", mensuel: true },
  ];
  it("1re semaine (lundi entre le 1er et le 7) : le point mensuel apparaît", () => {
    expect(estPremiereSemaineDuMois("2026-12-07")).toBe(true);
    expect(estPremiereSemaineDuMois("2027-02-01")).toBe(true);
    expect(pointsDeLaSemaine(gabarit, "2026-12-07").map((p) => p.cle)).toEqual(["huile", "pneu_de_secours"]);
  });
  it("autres semaines : le point mensuel n'apparaît pas", () => {
    expect(estPremiereSemaineDuMois("2026-12-14")).toBe(false);
    expect(estPremiereSemaineDuMois("2026-11-30")).toBe(false);
    expect(pointsDeLaSemaine(gabarit, "2026-12-14").map((p) => p.cle)).toEqual(["huile"]);
  });
});

describe("rappel seulement au bon jour et à la bonne heure (heure de Québec)", () => {
  const reglage = { jour: 1, heure: 10 }; // lundi 10 h
  it("lundi 10 h à Québec (15 h UTC) : oui", () => {
    expect(estMomentDuRappel(aQuebec("2026-12-14T10:05:00-05:00"), reglage)).toBe(true);
  });
  it("lundi 9 h : trop tôt", () => {
    expect(estMomentDuRappel(aQuebec("2026-12-14T09:59:00-05:00"), reglage)).toBe(false);
  });
  it("mardi 10 h : mauvais jour", () => {
    expect(estMomentDuRappel(aQuebec("2026-12-15T10:05:00-05:00"), reglage)).toBe(false);
  });
  it("10 h UTC un lundi (5 h à Québec) : non, le fuseau compte", () => {
    expect(estMomentDuRappel(new Date("2026-12-14T10:05:00Z"), reglage)).toBe(false);
  });
  it("rattrapage plus tard le même jour, jamais à 20 h ou après", () => {
    expect(estMomentDuRappel(aQuebec("2026-12-14T13:00:00-05:00"), reglage)).toBe(true);
    expect(estMomentDuRappel(aQuebec("2026-12-14T20:00:00-05:00"), reglage)).toBe(false);
  });
  it("heure réglée dans les heures de silence : repoussée à leur fin", () => {
    expect(heureEffectiveRappel(7, "21-09")).toBe(9);
    expect(heureEffectiveRappel(7, undefined)).toBe(7);
    expect(heureEffectiveRappel(21, "21-09")).toBeNull();
    expect(estMomentDuRappel(aQuebec("2026-12-14T07:30:00-05:00"), { jour: 1, heure: 7 }, "21-09")).toBe(false);
    expect(estMomentDuRappel(aQuebec("2026-12-14T09:00:00-05:00"), { jour: 1, heure: 7 }, "21-09")).toBe(true);
  });
});

describe("un seul rappel par camion et par semaine", () => {
  it("la mémoire d'une autre semaine est ignorée", () => {
    const brut = JSON.stringify({ semaine: "2026-12-07", vehicules: ["a"] });
    expect(lireEnvoyes(brut, "2026-12-14").size).toBe(0);
    expect(lireEnvoyes(brut, "2026-12-07").has("a")).toBe(true);
    expect(lireEnvoyes("pas du json", "2026-12-14").size).toBe(0);
  });
});
