/**
 * Pont MCP — fusion de deux projets d'un même client (app/(app)/projets/fusion-actions.ts, lib/projects/fusion.ts).
 * Voir modules/leads.ts pour le modèle. Deux entrées pour la même action (« une option qui supprime = deux entrées ») :
 * l'aperçu (dryRun, rien n'est écrit) est une lecture ; la fusion réelle SUPPRIME le projet absorbé (irréversible) :
 * catégorie « suppression » = approbation de l'admin, avec l'aperçu joint à la demande. Rien n'est envoyé au client.
 */
import { projetsFusionner } from "@/app/(app)/projets/fusion-actions";
import { S, str, type ActionMcp } from "../types";

const schema = {
  type: "object" as const,
  properties: { garderId: S.id("Projet gardé (celui qui reste)"), absorberId: S.id("Projet fusionné dans le gardé, puis supprimé") },
  required: ["garderId", "absorberId"],
};

export const ACTIONS_PROJETS_FUSION: ActionMcp[] = [
  {
    nom: "projets.fusionnerApercu",
    module: "projets",
    categorie: "lecture",
    description:
      "APERÇU de la fusion de deux projets du MÊME client (ex. une 2e soumission signée a ouvert un 2e projet pour le même chantier) : rien n'est écrit. Donne le nombre d'éléments déplacés par table, le revenu HT et le coût prévu (estimé) après fusion, les nouvelles dates, les à-faire en double qui seront retirés, les envois au client en attente qui seront annulés et les alertes (deux plans de démarrage, lien de suivi déjà envoyé au client, canaux de chat, rendus finaux, budget additionné, jobs réécrits ou annulés, sous-traitants). Refus : clients différents, projet archivé, comptabilité sur le projet absorbé (le message propose d'inverser le sens). Ensuite : projets.fusionner (approbation de l'admin).",
    schema,
    appeler: (a) => projetsFusionner(str(a.garderId), str(a.absorberId), true),
  },
  {
    nom: "projets.fusionner",
    module: "projets",
    categorie: "suppression",
    description:
      "Fusionne le projet absorberId DANS garderId (même client) : soumissions, plan, tâches, achats, à-faire, fichiers, budget, historique… passent au projet gardé en UNE transaction, puis le projet absorbé est SUPPRIMÉ (irréversible ; approbation de l'admin). Montants signés, PDF et liens de signature inchangés ; rien n'est envoyé au client. Voir d'abord projets.fusionnerApercu.",
    schema,
    appeler: (a) => projetsFusionner(str(a.garderId), str(a.absorberId), false),
    apercuApprobation: (a) => projetsFusionner(str(a.garderId), str(a.absorberId), true),
  },
];
