/**
 * Pont MCP — rattacher une soumission à un autre projet du même client (chantier « fusion de projets », 2026-12-17) :
 * app/(app)/devis/changer-projet-actions.ts. Voir modules/leads.ts pour le modèle. Catégorie interne : rien ne sort
 * du CRM, aucun montant ni écriture comptable ne change, rien n'est supprimé.
 */
import { changerProjetDevis } from "@/app/(app)/devis/changer-projet-actions";
import { S, str, type ActionMcp } from "../types";

export const ACTIONS_DEVIS_PROJET: ActionMcp[] = [
  {
    nom: "devis.changerProjet",
    module: "devis",
    categorie: "interne",
    description:
      "Rattache une soumission (signée ou non) à un AUTRE projet du MÊME client : seul son projet change, le contenu signé (lignes, montants, signature, contrat, PDF, lien de signature) reste identique. La suivent : ses factures (refus si l'une est comptabilisée ou payée), ses avenants, demandes de service, choix signés du configurateur, le document du contrat et le certificat, les éléments qu'elle a AJOUTÉS au plan (tâches, achats, équipement, à-faire) et les fiches / planches de son estimation. Une ligne dans la chronologie des deux projets. REFUSÉ pour la soumission qui porte le plan de démarrage de son projet (utiliser la fusion de projets), vers un projet archivé ou d'un autre client, et si ses tâches ont des liens de Gantt, des heures pointées ou des achats déjà facturés. N'envoie rien au client.",
    schema: {
      type: "object",
      properties: { quoteId: S.id("Soumission (devis)"), projectId: S.id("Projet de destination (même client)") },
      required: ["quoteId", "projectId"],
    },
    appeler: (a) => changerProjetDevis(str(a.quoteId), str(a.projectId)),
  },
];
