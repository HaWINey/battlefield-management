/**
 * Pont MCP — coût projeté d'un projet (lot 6) : lib/projects/projection.ts (pur) et projection-donnees.ts ;
 * app/(app)/projets/projection-actions.ts (seuil). Voir modules/leads.ts pour le modèle. Aucun outil dédié (plafond de 80
 * atteint) : tout passe par executer_action_crm. Montants : rôles des finances seulement. Rien n'est envoyé.
 */
import { seuilEcartMarge } from "@/app/(app)/projets/projection-actions";
import { projectionProjet } from "@/lib/projects/projection-donnees";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { S, exigerRole, nombre, str, type ActionMcp } from "../types";

export const ACTIONS_PROJETS_PROJECTION: ActionMcp[] = [
  {
    nom: "projets.projection",
    module: "projets",
    categorie: "lecture",
    description:
      "Coût projeté d'un projet (cockpit de la fiche) : par poste (main-d'œuvre, repas, matériaux, location, sous-traitance, autres frais, frais fixes) budget, réel à ce jour, engagé (bons de commande émis non encore facturés, par poste : matériaux, sous-traitance, location ; voir bons.lister), reste à faire (= budget non dépensé) et coût final prévu ; totaux : revenu signé HT (soumissions acceptées + avenants), coût prévu, coût réel, coût à terminer, coût projeté, marge finale prévue ($ et %), marge prévue de référence, écart en points, alerte d'écart (jaune dès la moitié du seuil, rouge au seuil ; sans montant), reste de main-d'œuvre au rythme actuel (indicatif, avancée des tâches 20–99 %), facturé HT, encaissé, reste à facturer, prochaine échéance de paiement, limites du calcul. Projet terminé : coût final = coût réel. Montants avant taxes (encaissé : taxes comprises). Rôles des finances.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      return (await projectionProjet(projectId)) ?? { ok: false, error: "Projet introuvable." };
    },
  },
  {
    nom: "projets.seuilEcartMarge",
    module: "projets",
    categorie: "interne",
    description: "Seuil de l'alerte d'écart de marge du cockpit des projets, en points sous la marge prévue (défaut 5, de 1 à 50). Affichage seulement, aucun envoi. Sans argument : lit le seuil.",
    schema: { type: "object", properties: { points: S.nombre("Nouveau seuil en points (1 à 50)") } },
    appeler: (a) => seuilEcartMarge(nombre(a.points) ?? null),
  },
];
