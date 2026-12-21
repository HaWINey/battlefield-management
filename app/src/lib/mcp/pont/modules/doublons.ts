/**
 * Pont MCP — doublons (2026-12-02) : page /clients/doublons, app/(app)/clients/doublons/actions.ts.
 * Voir modules/leads.ts pour le modèle. Une fusion SUPPRIME une fiche (irréversible) : catégorie « suppression » =
 * approbation de l'admin. Relier un lead à son client = interne. Rien n'est envoyé à personne.
 */
import { doublonsFusionnerClients, doublonsFusionnerLeads, doublonsRelierLead } from "@/app/(app)/clients/doublons/actions";
import { clientsEnDouble, leadsARelier, leadsEnDouble } from "@/lib/doublons/detection";
import { S, exigerRole, str, type ActionMcp } from "../types";

const ROLES = ["ADMIN", "OFFICE"] as const;

export const ACTIONS_DOUBLONS: ActionMcp[] = [
  {
    nom: "doublons.lister",
    module: "clients",
    categorie: "lecture",
    outil: "doublons_lister",
    description: "Doublons (page /clients/doublons) : groupes de clients en double (même téléphone, courriel ou nom ; avec le nombre de leads, projets, soumissions, factures de chaque fiche), groupes de leads en cours en double (même téléphone ou courriel) et leads pas reliés au client qui existe déjà avec leur téléphone ou courriel. Ensuite : doublons_fusionner_clients / doublons_fusionner_leads (approbation) ou doublons_relier_lead.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...ROLES);
      const [clients, leads, aRelier] = await Promise.all([clientsEnDouble(), leadsEnDouble(), leadsARelier()]);
      return { clients, leads, leadsARelier: aRelier };
    },
  },
  {
    nom: "doublons.fusionnerClients",
    module: "clients",
    categorie: "suppression",
    outil: "doublons_fusionner_clients",
    description: "Fusionne le client absorberId DANS garderId : leads, projets, soumissions, factures, fichiers, messages… passent à la fiche gardée, les champs vides de celle-ci sont comblés, puis la fiche absorbée est SUPPRIMÉE (irréversible ; approbation de l'admin). Une seule transaction : en cas de conflit, rien ne change.",
    schema: { type: "object", properties: { garderId: S.id("Client gardé"), absorberId: S.id("Client fusionné puis supprimé") }, required: ["garderId", "absorberId"] },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      return doublonsFusionnerClients(str(a.garderId), str(a.absorberId));
    },
  },
  {
    nom: "doublons.fusionnerLeads",
    module: "leads",
    categorie: "suppression",
    outil: "doublons_fusionner_leads",
    description: "Fusionne le lead absorberId DANS garderId : messages, soumissions, tâches, RDV, photos, historique passent au lead gardé ; le RDV et ses rappels sont gardés, la pub Meta d'origine aussi, l'étape retenue est la plus avancée (jamais Perdu si l'autre est vivante) ; les autres relances planifiées du lead absorbé sont annulées, puis il est SUPPRIMÉ (irréversible ; approbation de l'admin).",
    schema: { type: "object", properties: { garderId: S.id("Lead gardé"), absorberId: S.id("Lead fusionné puis supprimé") }, required: ["garderId", "absorberId"] },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      return doublonsFusionnerLeads(str(a.garderId), str(a.absorberId));
    },
  },
  {
    nom: "doublons.relierLead",
    module: "leads",
    categorie: "interne",
    outil: "doublons_relier_lead",
    description: "Relie un lead (sans client) au client existant qui a le même téléphone ou courriel (voir doublons_lister.leadsARelier).",
    schema: { type: "object", properties: { leadId: S.id("Lead"), clientId: S.id("Client") }, required: ["leadId", "clientId"] },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      return doublonsRelierLead(str(a.leadId), str(a.clientId));
    },
  },
];
