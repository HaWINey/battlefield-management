import { describe, expect, it } from "vitest";
import type { Postes, Prevu } from "@/lib/prevu-reel";
import { construireSuivi, lireSante, referenceCout } from "./suivi-couts";

const postes = (o: Partial<Postes> = {}): Postes => ({ heures: 0, joursChantier: 0, joursPersonnes: 0, mainOeuvre: 0, repas: 0, materiaux: 0, location: 0, sousTraitance: 0, autres: 0, fraisFixes: 0, coutTotal: 0, ...o });

describe("suivi du coût au fil des jours", () => {
  it("cumule heures (× taux) et achats jour après jour, jours vides compris", () => {
    const p = construireSuivi([{ jour: "2026-12-01", heures: 8 }, { jour: "2026-12-01", achat: 343.66 }, { jour: "2026-12-03", heures: 7 }, { jour: "2026-12-03", achat: 60 }], { debut: "2026-12-01", fin: "2026-12-04", tauxHoraire: 65 });
    expect(p.map((x) => x.jour)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(p[0]).toMatchObject({ heures: 8, mainOeuvre: 520, achats: 343.66, totalCumul: 863.66 });
    expect(p[1]).toMatchObject({ heures: 0, achats: 0, totalCumul: 863.66 });
    expect(p[3]).toMatchObject({ heuresCumul: 15, mainOeuvreCumul: 975, achatsCumul: 403.66, totalCumul: 1378.66 });
  });
  it("un achat fait avant le début ou des heures après la fin élargissent la période", () => {
    const p = construireSuivi([{ jour: "2026-11-28", achat: 100 }, { jour: "2026-12-06", heures: 2 }], { debut: "2026-12-01", fin: "2026-12-04", tauxHoraire: 65 });
    expect(p[0].jour).toBe("2026-11-28");
    expect(p[p.length - 1]).toMatchObject({ jour: "2026-12-06", totalCumul: 230 });
  });
  it("aucun mouvement : une ligne plate à zéro sur la période", () => {
    const p = construireSuivi([], { debut: "2026-12-01", fin: "2026-12-02", tauxHoraire: 65 });
    expect(p.map((x) => x.totalCumul)).toEqual([0, 0]);
  });
  it("santé : dépensé plus vite qu'avancé, dépassement, projection et marge projetée", () => {
    expect(lireSante(809.33, 1618.66, 50, 3375)).toMatchObject({ consommePct: 50, alerte: null, projection: 1618.66, margeProjetee: 1756.34 });
    expect(lireSante(1200, 1618.66, 40, 3375).alerte).toMatch(/74 % du coût prévu dépensé pour 40 % d'avancée/);
    expect(lireSante(2000, 1618.66, 90, 3375).alerte).toMatch(/dépassé de 24 %/);
    expect(lireSante(300, 1618.66, 5, 3375)).toMatchObject({ projection: null, alerte: null });
    expect(lireSante(0, null, null, null)).toMatchObject({ consommePct: null, projection: null, margeProjetee: null, alerte: null });
  });

  it("L2B-01 : budget interne partiel (matériaux seulement) → comparé sur les postes budgétés, pas de fausse alerte", () => {
    // Soumission : 80 h et 6 000 $ de matériaux ; budget interne : MATÉRIAUX 5 000 $ seulement.
    const prevu: Prevu = { ...postes({ heures: 80, mainOeuvre: 5200, materiaux: 5000, coutTotal: 5000 }), source: "mixte", sources: { heures: "soumission", mainOeuvre: "soumission", materiaux: "budget", repas: "soumission", location: "soumission", sousTraitance: "soumission", autres: "soumission", fraisFixes: "soumission" }, horsTotal: ["mainOeuvre"] };
    // Réel : 80 h pointées (5 200 $) + 3 000 $ d'achats.
    const reel = postes({ heures: 80, mainOeuvre: 5200, materiaux: 3000, coutTotal: 8200 });
    const r = referenceCout({ prevu, reel }, 8200);
    expect(r).toEqual({ coutPrevu: 5000, coutReelCompare: 3000, postes: ["matériaux"] });
    expect(lireSante(r.coutReelCompare, r.coutPrevu, 50, null).alerte).toBeNull();
  });
  it("L2B-01 : budget interne complet dépassé → alerte", () => {
    const tout = { heures: "budget", mainOeuvre: "budget", materiaux: "budget", repas: "budget", location: "budget", sousTraitance: "budget", autres: "budget", fraisFixes: "budget" } as const;
    const prevu: Prevu = { ...postes({ heures: 60, mainOeuvre: 3900, materiaux: 3000, coutTotal: 6900 }), source: "interne", sources: { ...tout }, horsTotal: [] };
    const reel = postes({ heures: 80, mainOeuvre: 5200, materiaux: 3000, coutTotal: 8200 });
    const r = referenceCout({ prevu, reel }, 8200);
    expect(r).toMatchObject({ coutPrevu: 6900, coutReelCompare: 8200 });
    expect(lireSante(r.coutReelCompare, r.coutPrevu, 90, null).alerte).toMatch(/dépassé de 19 %/);
  });
  it("L2B-01 : sans budget interne, le coût réel du suivi est comparé à la soumission sans repas ni frais fixes", () => {
    const prevu: Prevu = { ...postes({ mainOeuvre: 1000, repas: 90, materiaux: 500, fraisFixes: 702, coutTotal: 2292 }), source: "soumission" };
    expect(referenceCout({ prevu, reel: postes() }, 1200)).toEqual({ coutPrevu: 1500, coutReelCompare: 1200, postes: null });
    expect(referenceCout(null, 1200)).toEqual({ coutPrevu: null, coutReelCompare: 1200, postes: null });
  });
});
