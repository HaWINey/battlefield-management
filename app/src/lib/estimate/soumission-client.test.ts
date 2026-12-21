import { describe, it, expect } from "vitest";
import { brouillonDepuisEstimation, deroulementOption, materiauxOption, quandPhase, remplirModele } from "./soumission-client";
import type { ResultatEstimation, ResultatOption } from "./types";

const opt = (numero: number, ht: number, jours: number): ResultatOption => ({
  numero, titre: `Option ${numero}`, taches: [], materiaux: [{ materialId: "M", nom: "Pierre", quantiteNette: 1, quantiteBrute: 1, quantiteAchat: 15.5, unite: "tonne", uniteAchat: "tonne", vendorId: "A", vendorNom: "A", prixUnitaire: 20.7, prixDate: "2026-11-08", rangSource: 2, montant: 320.85, avertissements: [] }],
  livraisons: [], fournisseurs: { retenu: "x", total: 0, alternative: null, ecart: null }, equipement: [], sousTraitance: [], forfaits: [],
  planification: { jours, joursAttente: 0, equipe: 2, heuresPersonne: 10, calendrier: [] },
  couts: { mainOeuvre: 1, repas: 0, fraisFixes: 0, mobilisation: 0, trajet: 0, materiaux: 320.85, livraisons: 0, equipement: 0, sousTraitance: 0, forfaits: 0, contingence: 0, total: 999 },
  prix: { avantTaxes: ht, tps: ht * 0.05, tvq: ht * 0.09975, total: ht * 1.14975, acompte: 0, margeBrutePct: 20 }, etapesClient: ["Excavation", "Pose du pavé"], avertissements: ["interne"], bloquants: [],
});
const resultat = (forfait = true): ResultatEstimation => ({
  options: [opt(1, 16630, 4), opt(2, 1300, 0.5)],
  forfait: forfait ? { options: [1, 2], jours: 4, prixSepares: 17930, prixForfait: 17445, economie: 485, tps: 872.25, tvq: 1740.14, total: 20057.39 } : null,
  versions: { assemblies: {}, pricingPolicyId: "p", calculeLe: "x" }, verrouillable: true,
});
const contexte = {
  projet: "Patio et nettoyage", client: { nom: "Julie Tremblay", adresse: null, telephone: null, courriel: null }, acomptePct: 20,
  options: [
    { numero: 1, titre: "Patio", lignes: [{ assemblyCode: "PATIO_PAVE", mesures: { surface: 400, materiauPave: "PS-07-PROM60-72" } }] },
    { numero: 2, titre: "Nettoyage", lignes: [{ assemblyCode: "NETTOYAGE_POLYMERE", mesures: { surface: 300 } }] },
  ],
  assemblages: {
    PATIO_PAVE: { nom: "Patio", description: "Patio de {surface} pi² en {materiauPave}, fondation de {epaisseurPo} po.", defauts: { epaisseurPo: 8 } },
    NETTOYAGE_POLYMERE: { nom: "Nettoyage", description: "Nettoyage et polymère de {surface} pi².", defauts: {} },
  },
  nomsMateriaux: { "PS-07-PROM60-72": "Proma - 60mm — Gris ciel (Pavé Sélect)" },
};

describe("R27 — soumission client depuis l'estimation", () => {
  it("description tirée du modèle (mesures, défauts, nom du matériau), durée, étapes, prix ; forfait calculé", () => {
    const d = brouillonDepuisEstimation(resultat(), contexte);
    expect(d.options[0].description).toBe("Patio de 400 pi² en Proma - 60mm — Gris ciel, fondation de 8 po. Durée estimée des travaux : 4 jours.");
    expect(d.options[1].description).toMatch(/300 pi².*1 jour/);
    expect(d.options[0].etapes).toEqual(["Excavation", "Pose du pavé"]);
    expect(d.options[0].ht).toBe(16630);
    expect(d.structure).toBe("RABAIS");
    expect(d.forfait).toEqual({ titre: "Les deux projets", options: [1, 2], ht: 17445, texte: null });
  });
  it("étapes écrites à la main (option) : imprimées à la place de celles des recettes", () => {
    const perso = ["Nettoyage à la machine à pression", "Application du nouveau sable polymère", "Nettoyage final"];
    const d = brouillonDepuisEstimation(resultat(), { ...contexte, options: [{ ...contexte.options[0], etapesClientPerso: perso }, contexte.options[1]] });
    expect(d.options[0].etapes).toEqual(perso);
    expect(d.options[1].etapes).toEqual(["Excavation", "Pose du pavé"]);
  });
  it("aucun coût interne ni quantité de matériau ni avertissement interne dans la soumission client", () => {
    const json = JSON.stringify(brouillonDepuisEstimation(resultat(false), contexte));
    // Depuis le 2026-11-10 (décision de l'admin) le NOM des matériaux est montré au client ; jamais la quantité ni le coût.
    expect(json).not.toMatch(/320\.85|15\.5|20\.7|tonne|interne|margeBrute|999/);
    expect(brouillonDepuisEstimation(resultat(false), contexte).options[0].materiaux).toEqual(["Pierre"]);
    expect(brouillonDepuisEstimation(resultat(false), contexte).structure).toBe("A_LA_CARTE");
  });
  it("modèle : valeurs manquantes retirées proprement", () => {
    expect(remplirModele("Muret de {surfaceFace} pi² sur {longueur} pi.", { surfaceFace: 50 }, {}, {})).toBe("Muret de 50 pi² sur pi.");
  });
});

describe("PDF du client — déroulement et matériaux tirés de l'estimation", () => {
  const tache = (nom: string, joursIndex: number[]) => ({ code: nom, nom, quantite: 1, unite: "pi²", tauxProduction: 1, tauxSource: "MANUEL", facteur: 1, heuresPersonne: 8, equipe: 2, joursIndex });
  it("jours d'une phase en clair", () => {
    expect([quandPhase([1]), quandPhase([2, 3]), quandPhase([2, 3, 4]), quandPhase([])]).toEqual(["Jour 1", "Jours 2 et 3", "Jours 2 à 4", ""]);
  });
  it("phases dans l'ordre du chantier ; le temps de séchage est signalé", () => {
    const o = { ...opt(1, 1000, 4), taches: [tache("Pose du pavé", [2, 3, 4]), tache("Excavation", [1])] };
    o.planification = { ...o.planification, joursAttente: 1 };
    expect(deroulementOption(o)).toEqual([{ phase: "Excavation", quand: "Jour 1" }, { phase: "Pose du pavé", quand: "Jours 2 à 4" }, { phase: "Temps de séchage (aucun travail sur place)", quand: "1 jour" }]);
  });
  it("matériaux : noms nettoyés, sans doublon, sans la disposition des débris ni les matériaux à quantité nulle", () => {
    const m = (nom: string, categorie: string, quantiteAchat = 1) => ({ ...opt(1, 1, 1).materiaux[0], nom, categorie, quantiteAchat });
    const o = { ...opt(1, 1000, 4), materiaux: [m("Proma - 60mm — Gris ciel (Pavé Sélect)", "PAVE"), m("Pierre 0-¾ net", "AGREGATS"), m("Conteneur de disposition", "DISPOSITION"), m("Pierre 0-¾ net", "AGREGATS"), m("Géotextile", "AUTRE", 0)] };
    expect(materiauxOption(o)).toEqual(["Proma - 60mm — Gris ciel", "Pierre 0-¾ net"]);
  });
});
