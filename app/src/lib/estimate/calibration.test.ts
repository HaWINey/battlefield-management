import { describe, it, expect } from "vitest";
import { multiplicateurRencontre, observation, precision, proposerTaux } from "./calibration";

const MAINTENANT = "2026-11-08T12:00:00.000Z";
const FACTEURS = [{ code: "ACCES", categoriesTaches: ["EXCAVATION"], choix: [{ valeur: "normal", multiplicateur: 1 }, { valeur: "difficile", multiplicateur: 1.3 }] }];

describe("Calibration des taux (R36–R39)", () => {
  it("R36 — taux observé = quantité / heures ; normalisé par les facteurs rencontrés de sa catégorie", () => {
    expect(observation(300, 20, 1)).toEqual({ tauxObserve: 15, tauxNormalise: 15 });
    expect(observation(100, 10, multiplicateurRencontre(["ACCES:difficile"], "EXCAVATION", FACTEURS))).toEqual({ tauxObserve: 10, tauxNormalise: 13 });
    expect(multiplicateurRencontre(["ACCES:difficile"], "PAVAGE", FACTEURS)).toBe(1);
    expect(observation(0, 10, 1)).toBeNull();
    expect(observation(10, 0, 1)).toBeNull();
  });
  it("R37 — 5 observations dont 1 aberrante → taux proposé sans l'aberrante, pondéré par les heures", () => {
    const obs = [15, 16, 14, 15.5, 60].map((t, i) => ({ tauxNormalise: t, heuresPersonne: i === 1 ? 20 : 10, date: "2026-09-01" }));
    const p = proposerTaux(obs, MAINTENANT)!;
    expect(p.ecartees).toBe(1);
    expect(p.retenues).toBe(4);
    expect(p.taux).toBeCloseTo((15 * 10 + 16 * 20 + 14 * 10 + 15.5 * 10) / 50, 4);
  });
  it("R37 — moins de 3 observations, ou plus vieilles que 12 mois → pas de proposition", () => {
    expect(proposerTaux([{ tauxNormalise: 10, heuresPersonne: 5, date: "2026-10-01" }, { tauxNormalise: 11, heuresPersonne: 5, date: "2026-10-01" }], MAINTENANT)).toBeNull();
    expect(proposerTaux([1, 2, 3].map(() => ({ tauxNormalise: 10, heuresPersonne: 5, date: "2025-06-01" })), MAINTENANT)).toBeNull();
  });
  it("R39 — écart moyen heures réelles vs prévues", () => {
    expect(precision([{ heuresPersonne: 12, heuresPrevues: 10 }, { heuresPersonne: 9, heuresPrevues: 10 }, { heuresPersonne: 5, heuresPrevues: null }])).toEqual({ ecartMoyenPct: 5, n: 2 });
    expect(precision([])).toBeNull();
  });
});
