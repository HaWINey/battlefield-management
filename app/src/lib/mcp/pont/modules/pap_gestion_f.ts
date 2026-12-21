/**
 * Pont MCP — gestion du porte-à-porte, chantier F (plan 18, T3.1 ; T3.5 présence aux RDV) : découpe automatique d'un
 * territoire (app/(app)/porte-a-porte/actions.ts) (le suivi des RDV est dans modules/pap_gestion_f_agenda.ts).
 * Voir modules/leads.ts pour le modèle : on appelle l'action EXPORTÉE (rôle, audit et effets = ceux de l'interface).
 */
import { apercuDecoupeAction, decouperTerritoireAction } from "@/app/(app)/porte-a-porte/actions";
import { S, booleen, nombre, str, type ActionMcp } from "../types";

export const ACTIONS_PAP_GESTION_F: ActionMcp[] = [
  {
    nom: "pap.apercuDecoupeTerritoire",
    module: "pap",
    description: "Aperçu de la découpe automatique d'un territoire du porte-à-porte en N secteurs de tailles presque égales (rien n'est créé) : nombre de portes de chaque secteur et son polygone.",
    categorie: "lecture",
    schema: { type: "object", properties: { territoireId: S.id("Territoire à couper"), secteurs: S.nombre("Nombre de secteurs (2 à 50)") }, required: ["territoireId", "secteurs"] },
    appeler: (a) => apercuDecoupeAction(str(a.territoireId), nombre(a.secteurs) ?? 0),
  },
  {
    nom: "pap.decouperTerritoire",
    module: "pap",
    description: "Coupe un territoire du porte-à-porte en N secteurs (nouveaux territoires « <nom> 1 », « <nom> 2 »…, mêmes dates). Le territoire d'origine est désactivé (jamais effacé) sauf si desactiverOrigine = false.",
    categorie: "interne",
    schema: {
      type: "object",
      properties: { territoireId: S.id("Territoire à couper"), secteurs: S.nombre("Nombre de secteurs (2 à 50)"), desactiverOrigine: S.bool("Désactiver le territoire d'origine (défaut : oui)") },
      required: ["territoireId", "secteurs"],
    },
    appeler: (a) => decouperTerritoireAction(str(a.territoireId), nombre(a.secteurs) ?? 0, a.desactiverOrigine === undefined ? true : booleen(a.desactiverOrigine)),
  },
];
