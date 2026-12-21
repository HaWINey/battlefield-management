import { describe, expect, it } from "vitest";
import {
  categoriesTravaux, comparables, comparer, facteurTempsDepuis, optionsRetenues, posteDuCompte,
  prevuDepuisBudget, prevuDepuisDetails, reelDepuis, reperesPourIa, ressemblance, type Comparaison, type Prevu,
} from "./prevu-reel";
import { calculerCout, type EstimationDetail } from "./soumission-pricing";

const pave: EstimationDetail = {
  mainOeuvre: { employes: 3, jours: 2, heuresParJour: 8 },
  equipement: [{ nom: "Pelle 1.7T", jours: 2 }],
  materiaux: [
    { nom: "Pierre 0 ¾", quantite: 10, unite: "tonne", prixUnitaire: 20 },
    { nom: "Sous-traitance — électricité", quantite: 1, unite: "forfait", prixUnitaire: 500 },
  ],
};

describe("prevuDepuisDetails", () => {
  it("reprend EXACTEMENT le coût de la soumission (même règles que calculerCout)", () => {
    const p = prevuDepuisDetails([pave]);
    expect(p.heures).toBe(48);
    expect(p.joursChantier).toBe(2);
    expect(p.materiaux).toBe(200);
    expect(p.sousTraitance).toBe(500);
    expect(p.coutTotal).toBe(calculerCout(pave).coutTotal);
  });
  it("additionne plusieurs options retenues", () => {
    expect(prevuDepuisDetails([pave, pave]).coutTotal).toBeCloseTo(2 * calculerCout(pave).coutTotal, 2);
  });
  it("budget ÷ markup", () => {
    expect(prevuDepuisBudget(1300).coutTotal).toBe(1000); // markup 1,30 (L'admin, 2026-11-08)
  });
});

describe("optionsRetenues", () => {
  const opts = [{ numero: 1, titre: "A", ht: 2000 }, { numero: 2, titre: "B", ht: 5000 }];
  it("options signées par le client", () => {
    expect(optionsRetenues(opts, [{ description: "Option 2 — B" }], null)).toEqual([1]);
  });
  it("option unique", () => {
    expect(optionsRetenues([opts[0]], null, null)).toEqual([0]);
  });
  it("option la plus proche du budget (±10 %), sinon somme, sinon inconnu", () => {
    expect(optionsRetenues(opts, null, 4800)).toEqual([1]);
    expect(optionsRetenues(opts, null, 7000)).toEqual([0, 1]);
    expect(optionsRetenues(opts, null, 3500)).toBeNull();
    expect(optionsRetenues(opts, null, null)).toBeNull();
  });
});

describe("reelDepuis", () => {
  it("heures, jours de chantier et jours-personnes en heure de Québec", () => {
    const r = reelDepuis(
      [
        // 23 h 30 à Québec le 1er (03:30 UTC le 2) et 10 h le 1er : même jour de chantier
        { resourceId: "a", clockIn: new Date("2026-06-02T03:30:00Z"), heures: 2 },
        { resourceId: "a", clockIn: new Date("2026-06-01T14:00:00Z"), heures: 6 },
        { resourceId: "b", clockIn: new Date("2026-06-01T14:00:00Z"), heures: 8 },
        { resourceId: "b", clockIn: new Date("2026-06-03T14:00:00Z"), heures: 8 },
      ],
      [{ montant: 300, compte: "5000" }, { montant: 200, compte: "5150" }, { montant: 50, compte: "6100" }],
    );
    expect(r.heures).toBe(24);
    expect(r.joursChantier).toBe(2);
    expect(r.joursPersonnes).toBe(3);
    expect(r.materiaux).toBe(300);
    expect(r.location).toBe(200);
    expect(r.autres).toBe(50);
    expect(r.coutTotal).toBe(24 * 65 + 3 * 30 + 300 + 200 + 50 + 2 * 702);
  });
  it("postes par compte du plan de Exemple", () => {
    expect(posteDuCompte("5000")).toBe("materiaux");
    expect(posteDuCompte("5350")).toBe("materiaux");
    expect(posteDuCompte("5200")).toBe("location");
    expect(posteDuCompte("5100")).toBe("sousTraitance");
    expect(posteDuCompte("5050")).toBe("mainOeuvre");
    expect(posteDuCompte("6900")).toBe("autres");
  });
});

function cmp(nom: string, texte: string, prevuH: number, reelH: number, statut = "TERMINE", source: Prevu["source"] = "soumission"): Comparaison {
  const d: EstimationDetail = { mainOeuvre: { employes: 2, jours: prevuH / 16, heuresParJour: 8 }, equipement: [], materiaux: [{ nom: "x", quantite: 1, unite: "u", prixUnitaire: 1000 }] };
  const prevu: Prevu = source === "soumission" ? { ...prevuDepuisDetails([d]), source, soumission: "SOU-1", options: [texte] } : { ...prevuDepuisBudget(5000), source };
  const pts = Array.from({ length: Math.round(reelH / 8) }, (_, i) => ({ resourceId: "a", clockIn: new Date(Date.UTC(2026, 5, 1 + i, 14)), heures: 8 }));
  return comparer({
    projectId: nom, nom, client: "c", statut, fin: new Date("2026-06-30"), texte, prixVenduHT: 5000,
    prevu, reel: reelDepuis(pts, [{ montant: 1200, compte: "5000" }]), nbAchats: 1,
  });
}

describe("comparer / apprentissage", () => {
  it("ratios et fiabilité", () => {
    const c = cmp("A", "Pavé entrée", 32, 48);
    expect(c.ratioHeures).toBe(1.5);
    expect(c.ratioAchats).toBe(1.2);
    expect(c.fiable).toBe(true);
    expect(c.categories).toContain("pave");
  });
  it("pas fiable sans heures, en cours, ou sans soumission détaillée — et dit pourquoi", () => {
    const sansH = cmp("B", "Pavé", 32, 0);
    expect(sansH.fiable).toBe(false);
    expect(sansH.manques.join()).toMatch(/aucune heure/);
    expect(cmp("C", "Pavé", 32, 48, "EN_COURS").fiable).toBe(false);
    const budget = cmp("D", "Pavé", 32, 48, "TERMINE", "budget");
    expect(budget.fiable).toBe(false);
    expect(budget.ratioHeures).toBeNull();
    expect(budget.ratioCout).not.toBeNull();
  });
  it("facteur de temps = médiane bornée, ≥ 2 chantiers", () => {
    expect(facteurTempsDepuis([cmp("A", "Pavé", 32, 48)]).facteur).toBe(1);
    expect(facteurTempsDepuis([cmp("A", "Pavé", 32, 48), cmp("B", "Muret", 32, 40)]).facteur).toBe(1.35);
    expect(facteurTempsDepuis([cmp("A", "Pavé", 32, 40), cmp("B", "Muret", 32, 32), cmp("C", "x", 32, 24)])).toEqual({ facteur: 1, n: 3 });
  });
  it("comparables : même type de travaux d'abord, jamais l'intérieur pour du pavé", () => {
    const hist = [cmp("Cuisine Tremblay", "Rénovation cuisine armoires", 64, 80), cmp("Pavé Roy", "Pavé chemin avant", 32, 48), cmp("Polymère Gagnon", "Nettoyage pavé polymère", 16, 16)];
    const r = comparables("Pavé uni-pierre dans l'entrée + polymère", hist);
    expect(r.map((c) => c.nom)).toEqual(["Polymère Gagnon", "Pavé Roy"]);
    expect(comparables("Refaire la salle de bain", hist)).toEqual([]);
    expect(ressemblance(categoriesTravaux("cuisine"), categoriesTravaux("salle de bain"))).toBe(0.25);
  });
  it("repères pour l'IA : chiffres prévu → réel et consigne de calibrage", () => {
    const t = reperesPourIa([cmp("Pavé Roy", "Pavé chemin", 32, 48)]);
    expect(t).toContain("« Pavé Roy »");
    expect(t).toContain("prévues 32 → réelles 48 (×1.5)");
    expect(t).toMatch(/calibrer/);
    expect(reperesPourIa([])).toBe("");
  });
});
