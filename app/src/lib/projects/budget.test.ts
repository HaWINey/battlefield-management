import { describe, expect, it } from "vitest";
import { fusionnerPrevu, prevuDepuisEstimation, comparer, reelSurPostesBudgetes, type Postes, type Prevu } from "@/lib/prevu-reel";
import { POSTES_BUDGET, CLE_DU_POSTE, estPosteBudget, type LigneBudget } from "./budget-postes";

/** Estimation de SOU-2026-0106 (manteau de foyer) : 23 h vendues, 3 jours, 1 personne. */
const COUTS = { mainOeuvre: 1495, repas: 90, fraisFixes: 1050, mobilisation: 0, trajet: 0, materiaux: 0, livraisons: 0, equipement: 0, sousTraitance: 0, forfaits: 0, contingence: 79.25, total: 2714.25 };
const PLAN = { jours: 3, joursAttente: 0, equipe: 1, heuresPersonne: 23, calendrier: [] };
const soumission = (): Prevu => ({ ...prevuDepuisEstimation([{ couts: COUTS, planification: PLAN }]), source: "soumission", soumission: "SOU-2026-0106", options: ["Manteau de foyer"] });
const ligne = (poste: LigneBudget["poste"], o: Partial<LigneBudget> = {}): LigneBudget => ({ poste, montant: null, heures: null, depuisListeAchat: false, ajustement: null, note: null, ...o });
const reel = (): Postes => ({ heures: 0, joursChantier: 0, joursPersonnes: 0, mainOeuvre: 0, repas: 0, materiaux: 0, location: 0, sousTraitance: 0, autres: 0, fraisFixes: 0, coutTotal: 0 });

describe("postes du budget interne", () => {
  it("liste fixe, alignée sur les lignes de la carte", () => {
    expect([...POSTES_BUDGET]).toEqual(["HEURES", "MAIN_OEUVRE", "REPAS", "MATERIAUX", "LOCATION_CARBURANT", "SOUS_TRAITANCE", "AUTRES_FRAIS", "FRAIS_FIXES"]);
    expect(CLE_DU_POSTE.LOCATION_CARBURANT).toBe("location");
    expect(estPosteBudget("MATERIAUX")).toBe(true);
    expect(estPosteBudget("Matériaux")).toBe(false);
  });
});

describe("prévu tiré de l'estimation de l'estimateur", () => {
  it("coûts des options retenues : contingence dans « autres », total = somme des lignes", () => {
    const p = prevuDepuisEstimation([{ couts: COUTS, planification: PLAN }]);
    expect(p).toMatchObject({ heures: 23, joursChantier: 3, joursPersonnes: 3, mainOeuvre: 1495, repas: 90, fraisFixes: 1050, autres: 79.25, materiaux: 0 });
    expect(p.coutTotal).toBe(2714.25);
  });
});

describe("fusion du budget interne et de la soumission", () => {
  it("sans budget interne : identique à la soumission (repli)", () => {
    const s = soumission();
    expect(fusionnerPrevu(s, [])).toBe(s);
    expect(fusionnerPrevu(null, [])).toBeNull();
  });

  it("cas de validation (Robert Essai) : 15 h, 975 $, matériaux 443,66 $, carburant 200 $ → 1 618,66 $, marge 1 756,34 $", () => {
    const p = fusionnerPrevu(soumission(), [
      ligne("HEURES", { heures: 15 }),
      ligne("MAIN_OEUVRE", { montant: 975 }),
      ligne("MATERIAUX", { montant: 443.66, depuisListeAchat: true, totalListeAchat: 343.66, ajustement: 100 }),
      ligne("LOCATION_CARBURANT", { montant: 200 }),
    ])!;
    expect(p.source).toBe("mixte");
    expect(p).toMatchObject({ heures: 15, mainOeuvre: 975, materiaux: 443.66, location: 200 });
    expect(p.coutTotal).toBe(1618.66);
    // Postes non budgétés : la soumission reste affichée, hors du coût prévu.
    expect(p).toMatchObject({ repas: 90, fraisFixes: 1050, autres: 79.25 });
    expect(p.sources).toMatchObject({ heures: "budget", mainOeuvre: "budget", materiaux: "budget", location: "budget", repas: "soumission", fraisFixes: "soumission", autres: "soumission", sousTraitance: "soumission" });
    expect(p.horsTotal).toEqual(["repas", "autres", "fraisFixes"]);
    const c = comparer({ projectId: "p", nom: "Robert Essai", client: "x", statut: "PLANIFIE", fin: null, texte: "", prixVenduHT: 3375, prevu: soumission(), affiche: p, reel: reel(), nbAchats: 0 });
    expect(c.margePrevue).toBe(1756.34);
    expect(c.margePrevuePct).toBe(52.04);
    // L'apprentissage garde la soumission.
    expect(c.prevuSoumission?.coutTotal).toBe(2714.25);
    expect(c.prevu?.coutTotal).toBe(1618.66);
    // Comparaison à postes égaux : le réel des postes budgétés seulement (ni repas ni frais fixes).
    const r = { ...reel(), mainOeuvre: 1040, repas: 60, materiaux: 400, location: 150, fraisFixes: 1000, coutTotal: 2650 };
    expect(reelSurPostesBudgetes({ prevu: p, reel: r })).toBe(1590);
    expect(reelSurPostesBudgetes({ prevu: soumission(), reel: r })).toBeNull();
  });

  it("heures budgétées sans main-d'œuvre : heures × taux horaire coût", () => {
    const p = fusionnerPrevu(soumission(), [ligne("HEURES", { heures: 15 })], 65)!;
    expect(p.mainOeuvre).toBe(975);
    expect(p.sources?.mainOeuvre).toBe("budget");
    expect(p.coutTotal).toBe(975);
    expect(fusionnerPrevu(soumission(), [ligne("HEURES", { heures: 10 })], 70)!.mainOeuvre).toBe(700);
  });

  it("tous les postes budgétés : source « interne », rien hors total ; un montant à 0 compte comme budgété", () => {
    const p = fusionnerPrevu(soumission(), [
      ligne("HEURES", { heures: 15 }), ligne("MAIN_OEUVRE", { montant: 975 }), ligne("REPAS", { montant: 0 }), ligne("MATERIAUX", { montant: 400 }),
      ligne("LOCATION_CARBURANT", { montant: 200 }), ligne("SOUS_TRAITANCE", { montant: 0 }), ligne("AUTRES_FRAIS", { montant: 0 }), ligne("FRAIS_FIXES", { montant: 0 }),
    ])!;
    expect(p.source).toBe("interne");
    expect(p.horsTotal).toEqual([]);
    expect(p.repas).toBe(0);
    expect(p.coutTotal).toBe(1575);
  });

  it("budget interne sans aucune soumission : source « interne », postes non budgétés à 0", () => {
    const p = fusionnerPrevu(null, [ligne("MATERIAUX", { montant: 500 })])!;
    expect(p).toMatchObject({ source: "interne", materiaux: 500, coutTotal: 500, repas: 0 });
  });

  it("sans budget interne la marge prévue se calcule sur la soumission", () => {
    const c = comparer({ projectId: "p", nom: "n", client: "x", statut: "PLANIFIE", fin: null, texte: "", prixVenduHT: 3375, prevu: soumission(), reel: reel(), nbAchats: 0 });
    expect(c.prevu?.source).toBe("soumission");
    expect(c.margePrevue).toBe(660.75);
  });
});
