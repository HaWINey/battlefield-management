/**
 * Module 16 — fabriques de données pour les tests du démarrage de projet (unitaires et intégration). Aucun effet :
 * des objets `ResultatOption` / `ContextePlan` minimaux, complétés par les champs que chaque test veut voir.
 */
import type { ResultatEstimation, ResultatOption } from "@/lib/estimate/types";
import type { ContextePlan } from "./plan";

type Tache = ResultatOption["taches"][number];
type Materiau = ResultatOption["materiaux"][number];
type Equipement = ResultatOption["equipement"][number];
type SousTraitance = ResultatOption["sousTraitance"][number];

export const tache = (code: string, joursIndex: number[], o: Partial<Tache> = {}): Tache => ({
  code, nom: code, quantite: 10, unite: "u", tauxProduction: 1, tauxSource: "CALIBRE", facteur: 1, heuresPersonne: 8, equipe: 2, joursIndex, ...o,
});

export const materiau = (materialId: string, quantiteAchat: number, o: Partial<Materiau> = {}): Materiau => ({
  materialId, nom: materialId, quantiteNette: quantiteAchat, quantiteBrute: quantiteAchat, quantiteAchat, unite: "u", uniteAchat: "u",
  vendorId: null, vendorNom: null, prixUnitaire: 10, prixDate: "2026-11-01", rangSource: 2, montant: quantiteAchat * 10, avertissements: [], ...o,
});

export const equipement = (equipmentTypeId: string, o: Partial<Equipement> = {}): Equipement => ({
  equipmentTypeId, nom: equipmentTypeId, jours: 1, mode: "POSSEDE", tarifRetenu: null, cout: 100, ...o,
});

export const sousTraitance = (cle: string, o: Partial<SousTraitance> = {}): SousTraitance => ({
  cle, sousTraitantId: null, sousTraitantNom: null, quantite: 1, unite: "forfait", prix: 1000, cout: 1000, prixVendu: 1300, avertissement: null, ...o,
});

/** Option : `calendrier` = pour chaque jour, les codes travaillés (vide = jour d'attente). */
export function option(numero: number, o: Partial<ResultatOption> & { jours?: string[][] } = {}): ResultatOption {
  const { jours, ...reste } = o;
  const cal = (jours ?? []).map((codes, i) => ({ jour: i + 1, attente: codes.length === 0, taches: codes.map((c) => ({ code: c, heures: 8 })) }));
  return {
    numero, titre: `Option ${numero}`,
    taches: [], materiaux: [], livraisons: [], fournisseurs: { retenu: "", total: 0, alternative: null, ecart: null }, equipement: [], sousTraitance: [], forfaits: [],
    planification: { jours: cal.length, joursAttente: cal.filter((j) => j.attente).length, equipe: 2, heuresPersonne: 0, calendrier: cal },
    couts: { mainOeuvre: 0, repas: 0, fraisFixes: 0, mobilisation: 0, trajet: 0, materiaux: 0, livraisons: 0, equipement: 0, sousTraitance: 0, forfaits: 0, contingence: 0, total: 0 },
    prix: { avantTaxes: 4000, tps: 200, tvq: 399, total: 4599, acompte: 0, margeBrutePct: 25 },
    etapesClient: [], avertissements: [], bloquants: [],
    ...reste,
  };
}

export const resultat = (options: ResultatOption[], forfait: ResultatEstimation["forfait"] = null): ResultatEstimation => ({
  options, forfait, versions: { assemblies: {}, pricingPolicyId: "p", calculeLe: "2026-11-01T00:00:00.000Z" }, verrouillable: true,
});

/** Lien matériau ↔ tâche (detailLignes) : le matériau est requis au début de la tâche `code`. */
export const detail = (liens: { code: string; materiaux: string[] }[]): NonNullable<ResultatOption["detailLignes"]> =>
  liens.map((l, i) => ({ ligne: i, taches: [{ code: l.code, nom: l.code, heures: 8, unite: "u", quantite: 1 }], materiaux: l.materiaux.map((m) => ({ ref: m, nom: m, quantite: 1, unite: "u" })) }));

export function contexte(c: Partial<ContextePlan> = {}): ContextePlan {
  return {
    options: [], typeSoumission: "EXTERIEUR", catalogueTaches: {}, delaiLivraison: {}, dateSignature: "2026-10-01", dateDebut: "2026-11-02",
    dateDebutStatut: "CONFIRMEE", margeAchatJoursOuvrables: 2, gabarit: [], acompteTexte: null, ...c,
  };
}
