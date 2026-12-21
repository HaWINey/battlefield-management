/**
 * Identités pour les tests (pas un fichier de test : importé par les *.test.ts).
 * - IDENTITE_OPERATRICE : les paramètres de l'organisation opératrice tels que la migration 20261115213517_organisation
 *   les insère → les tests vérifient que le rendu de Exemple n'a pas changé.
 * - IDENTITE_FICTIVE : « Toitures Test » → les tests vérifient qu'aucune valeur de Exemple ne fuit dans les gabarits.
 */
import { identiteDepuis, type Identite, type ParametresEntreprise } from "./identite";
import { BRANDKIT_OPERATEUR, type DonneesBrandKit } from "@/lib/marque/marque";

const VIDE = {
  neq: null, numeroTps: null, numeroTvq: null, piedFacture: null, debutExercice: "01-01", conditionsPaiementJours: 30,
} satisfies Partial<ParametresEntreprise>;

export const PARAMETRES_OPERATRICE: ParametresEntreprise = {
  ...VIDE,
  raisonSociale: "1234-5678 Québec inc.",
  nomCommercial: "Exemple Construction",
  neq: "1234567890",
  licenceRbq: "1234-5678-9-01",
  adresse: "100, rue Principale",
  ville: "Québec",
  province: "QC",
  codePostal: "G1A 1A1",
  telephone: "418-555-0100",
  telephoneSoumissions: "418 555-0142",
  courriel: "info@exemple-construction.ca",
  siteWeb: "exemple-construction.ca",
  couleurPrimaire: "#d04c6c",
  signatureCommunications: "Exemple",
  representant: "Alex Admin",
};

export const PARAMETRES_FICTIFS: ParametresEntreprise = {
  ...VIDE,
  raisonSociale: "1111-2222 Québec inc.",
  nomCommercial: "Toitures Test",
  licenceRbq: "1111-2222-33",
  adresse: "1, rue des Essais",
  ville: "Lévis",
  province: "QC",
  codePostal: "G6V 1A1",
  telephone: "581-555-0101",
  telephoneSoumissions: "581 555-0102",
  courriel: "bonjour@toitures-test.ca",
  siteWeb: "https://toitures-test.ca/",
  couleurPrimaire: "#225588",
  signatureCommunications: "Toto",
  representant: "Paule Essai",
};

/** BrandKit fictif (module 13) : bleu, logo déposé, ton et signature propres. */
export const BRANDKIT_FICTIF: DonneesBrandKit = {
  couleurPrimaire: "#225588", couleurSecondaire: "#163a5f", couleurAccent: "#f2a900", couleurTexteSurPrimaire: "#ffffff",
  policeTitres: "Inter", policeTexte: "Inter", rayonBordure: "0.5rem", tonCommunication: "Direct et sobre, vouvoiement.",
  signatureCourriel: "Toto", logoDocumentId: null, logoSombreDocumentId: null, iconeDocumentId: null, nuances: null,
};

export const IDENTITE_OPERATRICE: Identite = identiteDepuis(PARAMETRES_OPERATRICE, BRANDKIT_OPERATEUR, true);
export const IDENTITE_FICTIVE: Identite = identiteDepuis(PARAMETRES_FICTIFS, BRANDKIT_FICTIF, false);

/** Chaînes propres à Exemple qui ne doivent JAMAIS sortir d'un gabarit rendu avec une autre identité. */
export const CHAINES_OPERATRICE = [
  "1234-5678", "1234-5678-9", "exemple-construction", "555-0100", "555-0142", "Principale", "Alex Admin", "Exemple Construction",
  "EXEMPLE CONSTRUCTION", "l'admin",
];
