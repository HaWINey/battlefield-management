/**
 * Pont MCP — suivi d'un RDV « fait / client absent » (plan 18, T3.5 présence aux RDV, chantier F : server/pap/rdv-suivi.ts).
 * Module « agenda » (fonction CRM) : vaut pour tous les RDV, pas seulement ceux du porte-à-porte. Modèle : modules/leads.ts.
 */
import { marquerSuiviRdvAction } from "@/server/pap/rdv-suivi";
import { S, str, type ActionMcp } from "../types";

export const ACTIONS_PAP_GESTION_F_AGENDA: ActionMcp[] = [
  {
    nom: "agenda.rdvSuivi",
    module: "agenda",
    description: "Suivi d'un rendez-vous passé : COMPLETE (RDV fait), NO_SHOW (client absent) ou CONFIRME (annule la confirmation). Client absent : la date du RDV quitte la fiche du lead et ses rappels sont annulés (remise si on revient à CONFIRME). Alimente la présence aux RDV des statistiques du porte-à-porte. Rien n'est envoyé au client.",
    categorie: "interne",
    schema: { type: "object", properties: { appointmentId: S.id("Rendez-vous (Appointment)"), suivi: S.choix(["COMPLETE", "NO_SHOW", "CONFIRME"], "Suivi") }, required: ["appointmentId", "suivi"] },
    appeler: (a) => marquerSuiviRdvAction(str(a.appointmentId), str(a.suivi) as "COMPLETE" | "NO_SHOW" | "CONFIRME"),
  },
];
