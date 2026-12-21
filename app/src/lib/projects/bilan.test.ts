import { describe, expect, it } from "vitest";
import { Calendrier } from "./calendrier";
import { construireBilan } from "./bilan";
import type { BudgetLecture, LigneLecture } from "./budget";

const ligne = (poste: LigneLecture["poste"], libelle: string, soumission: number | null, interne: number | null, reel: number): LigneLecture => ({
  poste, libelle, source: interne != null ? "budget" : soumission != null ? "soumission" : "aucune", compte: poste !== "HEURES", prevu: interne ?? soumission, interne, soumission, reel,
});

const budget = (lignes: LigneLecture[], o: Partial<BudgetLecture> = {}): BudgetLecture => ({
  projectId: "p1", projet: "Pavé Tremblay", source: "soumission SOU-1", soumission: "SOU-1", lignes,
  coutPrevu: 3000, coutPrevuSoumission: 3000, coutReel: 3200, coutReelPostesBudgetes: null, prixVenteHT: 4000, margePrevue: 1000, margePrevuePct: 25, margeReellePct: 20, ...o,
});

const projet = { id: "p1", name: "Pavé Tremblay", status: "TERMINE", dateDebut: "2026-12-01", dateFin: "2026-12-04" };
const cal = new Calendrier();

describe("bilan de fin de projet", () => {
  it("constats par règles : heures, matériaux, durée, marge", () => {
    const b = construireBilan(projet, budget([
      ligne("HEURES", "Heures-personnes", 23, null, 31),
      ligne("MAIN_OEUVRE", "Main-d'œuvre", 1495, null, 2015),
      ligne("MATERIAUX", "Matériaux", 1000, null, 880),
      ligne("SOUS_TRAITANCE", "Sous-traitance", 500, null, 520),
    ]), ["2026-12-01", "2026-12-02", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"], cal);
    expect(b.constats).toEqual([
      "Main-d'œuvre : +35 % d'heures (31 h pour 23 h vendues).",
      "Matériaux : sous le prévu de 12 %.",
      "Durée : 5 jours travaillés pour 4 prévus (+1).",
      "Marge : 20 % réelle pour 25 % prévue (−5 points).",
    ]);
    expect(b.heures).toEqual({ vendues: 23, budget: null, reelles: 31 });
    expect(b.duree).toMatchObject({ prevueJours: 4, joursTravailles: 5, reelleJours: 5, premierPointage: "2026-12-01", dernierPointage: "2026-12-07" });
    expect(b.marge).toEqual({ prevue: 1000, prevuePct: 25, reelle: 800, reellePct: 20 });
    expect(b.postes.find((p) => p.poste === "MATERIAUX")).toMatchObject({ prevu: 1000, ecartPct: -12 });
  });
  it("budget interne : la comparaison se fait contre le budget ; au moins 3 constats même sans données", () => {
    const b = construireBilan(projet, budget([ligne("HEURES", "Heures-personnes", 23, 30, 31), ligne("MATERIAUX", "Matériaux", 1000, 800, 880)], { source: "budget interne" }), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"], cal);
    expect(b.constats[0]).toBe("Main-d'œuvre : +35 % d'heures (31 h pour 23 h vendues).");
    expect(b.constats[1]).toBe("Matériaux : au-dessus du budget de 10 %.");
    expect(b.constats[2]).toBe("Durée : 4 jours travaillés, comme prévu.");
    const vide = construireBilan({ ...projet, dateDebut: null, dateFin: null }, null, [], cal);
    expect(vide.constats.length).toBeGreaterThanOrEqual(3);
    expect(vide.constats[0]).toMatch(/aucune heure pointée/);
  });
});
