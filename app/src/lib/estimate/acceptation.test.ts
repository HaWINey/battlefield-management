import { describe, it, expect } from "vitest";
import { optionsSignees, jourOuvrable, planDeProjet } from "./acceptation";
import type { ResultatEstimation, ResultatOption } from "./types";

const option = (numero: number): ResultatOption => ({
  numero, titre: `O${numero}`,
  taches: [
    { code: "EXC", nom: "Excavation", quantite: 10, unite: "vg³", tauxProduction: 1.5, tauxSource: "x", facteur: 1, heuresPersonne: 8, equipe: 2, joursIndex: [1] },
    { code: "POSE", nom: "Pose", quantite: 400, unite: "pi²", tauxProduction: 15, tauxSource: "x", facteur: 1, heuresPersonne: 27, equipe: 2, joursIndex: [2, 3] },
  ],
  materiaux: [{ materialId: "P", nom: "Pierre", quantiteNette: 15, quantiteBrute: 15.4, quantiteAchat: 15.5, unite: "tonne", uniteAchat: "tonne", vendorId: "A", vendorNom: "Carrière A", prixUnitaire: 20.7, prixDate: "x", rangSource: 2, montant: 320.85, avertissements: [] }],
  livraisons: [], fournisseurs: { retenu: "", total: 0, alternative: null, ecart: null }, equipement: [], forfaits: [],
  sousTraitance: [{ cle: "plomberie-sdb", sousTraitantId: "s", sousTraitantNom: "Plomberie X", quantite: 1, unite: "forfait", prix: 1800, cout: 1800, prixVendu: 2340, avertissement: null }],
  planification: { jours: 3, joursAttente: 0, equipe: 2, heuresPersonne: 35, calendrier: [1, 2, 3].map((j) => ({ jour: j, attente: false, taches: [] })) },
  couts: { mainOeuvre: 2275, repas: 180, fraisFixes: 2106, mobilisation: 0, trajet: 0, materiaux: 320.85, livraisons: 140, equipement: 550, sousTraitance: 1800, forfaits: 0, contingence: 250, total: 7621.85 },
  prix: { avantTaxes: 10000, tps: 500, tvq: 997.5, total: 11497.5, acompte: 0, margeBrutePct: 23 }, etapesClient: [], avertissements: [], bloquants: [],
});
const r: ResultatEstimation = { options: [option(1), option(2)], forfait: null, versions: { assemblies: {}, pricingPolicyId: "p", calculeLe: "x" }, verrouillable: true };
const LUNDI = new Date(2026, 10, 9); // lundi 9 novembre 2026

describe("R28 — acceptation → plan de projet", () => {
  it("options signées lues dans les lignes signées (option seule ou forfait)", () => {
    expect(optionsSignees(["Option 2 — Nettoyage"])).toEqual([2]);
    expect(optionsSignees(["Forfait (options 1, 2) — Les deux projets : économie"])).toEqual([1, 2]);
  });
  it("jours ouvrables : vendredi + 1 jour → lundi", () => {
    expect(jourOuvrable(new Date(2026, 10, 13), 2).getDay()).toBe(1);
  });
  it("R28 — option 1 signée : tâches datées et dépendantes, budget par catégorie, achat par fournisseur, sous-traitant ; option 2 non signée → rien", () => {
    const p = planDeProjet(r, [1], { POSE: ["EXC"] }, LUNDI);
    expect(p.taches.map((t) => [t.nom, t.dateDebut.getDate(), t.dateFin.getDate(), t.predecesseurs])).toEqual([["Excavation", 9, 9, []], ["Pose", 10, 11, ["1:EXC"]]]);
    expect(p.budget).toEqual([
      { poste: "Main-d'œuvre", montant: 2455 }, { poste: "Matériaux", montant: 460.85 }, { poste: "Équipement", montant: 550 },
      { poste: "Sous-traitance", montant: 1800 }, { poste: "Frais de chantier", montant: 2106 }, { poste: "Contingence", montant: 250 },
    ]);
    expect(p.achats).toEqual([{ fournisseur: "Carrière A", avant: new Date(2026, 10, 5), lignes: ["Pierre : 15.5 tonne"] }]);
    expect(p.sousTraitants).toHaveLength(1);
    expect(p.dateFin.getDate()).toBe(11);
  });
  it("deux options signées : enchaînées (la 2e commence après la 1re)", () => {
    const p = planDeProjet(r, [1, 2], {}, LUNDI);
    expect(p.taches.filter((t) => t.option === 2)[0].dateDebut.getDate()).toBe(12);
    expect(p.budget.find((b) => b.poste === "Sous-traitance")?.montant).toBe(3600);
  });
});
