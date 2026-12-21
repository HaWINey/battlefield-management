/**
 * Pont MCP — module Tableau de bord « Ma journée » (app/(app)/dashboard, lib/tableau-bord ; 2026-12-02).
 * Voir modules/leads.ts pour le modèle.
 *  - lecture : la même « journée » que la page /dashboard (compteurs, fiches par étape qui traînent, liste Maintenant,
 *    agenda 7 jours, argent, vieux brouillons) ; lectures par prismaOrg (entreprise du jeton seulement).
 *  - actions : reporter une tâche à demain, marquer des avis lus, régler les délais « traîne ». Rien n'est envoyé.
 */
import { marquerAvisLus, reglerCadences, reglerSeuilsTraine, reporterADemain } from "@/app/(app)/dashboard/journee-actions";
import { lireCadences } from "@/lib/leads/cadences";
import { getOrgId } from "@/lib/organisation/contexte";
import { getDashboardData } from "@/server/dashboard";
import { maJournee } from "@/lib/tableau-bord/journee";
import { getBilanFunnel } from "@/lib/tableau-bord/bilan";
import { SEUILS_DEFAUT } from "@/lib/tableau-bord/regles";
import { lireListeFile } from "@/lib/tableau-bord/file";
import { fileDuJour } from "@/app/(app)/file/donnees";
import { canEditFinance, isOfficeOrAbove } from "@/lib/session";
import { S, booleen, exigerRole, liste, nombre, str, type ActionMcp } from "../types";

export const ACTIONS_TABLEAU_BORD: ActionMcp[] = [
  {
    nom: "tableau_bord.lire",
    module: "tableau_bord",
    categorie: "lecture",
    outil: "tableau_de_bord",
    description:
      "« Ma journée » (page /dashboard) : quoi faire maintenant. Compteurs (à appeler, RDV aujourd'hui / 7 jours, soumissions à faire, soumissions à signer dont chaudes) ; fiches (leads ouverts) PAR ÉTAPE avec le nombre qui TRAÎNENT (trop longtemps dans l'étape : nouveau 1 j, appel sans réponse 3 j, soumission à faire 3 j depuis la fin de la visite, soumission envoyée 14 j, RDV passé, rappel dû…) et la liste de ces fiches (raison, jours, téléphone) ; liste « Maintenant » priorisée (avis du système à traiter, appels de signature, premiers appels, soumissions à préparer, relances ; un élément par lead) ; avis informatifs ; agenda 7 jours (RDV, débuts de chantier, visites de service) ; argent (signé ce mois, à encaisser, en retard ; rôle finance) ; brouillons de soumission de plus de 14 jours. vue = moi (mes fiches + non assignées, défaut) ou tout.",
    schema: { type: "object", properties: { vue: S.choix(["moi", "tout"], "moi (défaut) ou tout") } },
    appeler: async (a) => {
      const user = await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const d = await getDashboardData(user.id, user.role);
      return maJournee({ userId: user.id, role: user.role, vue: str(a.vue) === "tout" ? "tout" : "moi", actions: d.actions, finance: canEditFinance(user.role) });
    },
  },
  {
    nom: "tableau_bord.bilan",
    module: "tableau_bord",
    categorie: "lecture",
    outil: "bilan_funnel",
    description:
      "Bilan du funnel de vente en un appel : urgent, soumissions chaudes, soumissions à faire, à contacter, insights du funnel, ménage. Même contenu que le bloc « Bilan » de la page /dashboard. urgent = messages entrants sans réponse (« pas reçu », annulation / report), avis à traiter, RDV dans 24 h avec l'adresse, soumissions qui expirent dans 48 h ; soumissionsChaudes = soumissions envoyées non signées, versions d'un même lead regroupées, triées par score (vues, ouverture récente, montant, sans relance, âge) avec badges chaude / jamais_ouverte / decision ; soumissionsAFaire = visite faite ou RDV passé sans soumission envoyée (groupes : en retard = visite finie depuis plus que le délai réglé, 72 h par défaut ; récentes ; proposition 3D), joursDepuisVisite (depuis la fin du dernier RDV non annulé / non absent), état du brouillon et du contrat ; aContacter = premiers appels, appelés sans réponse, rappels dus, plus tard sans date (badge lead_paye = lead SoumissionRénovation acheté non contacté après 24 h ; chronoAppel = minutes OUVRABLES 8 h – 20 h depuis l'arrivée d'un lead « Nouveau » jamais appelé, enRetard dès 5 min) ; funnel = entonnoir de N jours SANS les leads bidon + 3 à 5 constats ; menage = leads bidon, doublons, incohérences d'étape, soumissions envoyées de leads perdus, brouillons de plus de 14 jours (avec la correction proposée). Chaque ligne a leadId / quoteId (todoId pour un avis du système) et les actions possibles (faire avec lead_changer_etape, tache_creer, send_quote… ; fait = tache_statut FAIT, demain = tableau_bord.reporterADemain : rien n'est envoyé par cet outil). Montants pour l'équipe seulement, jamais dans un message au client.",
    schema: { type: "object", properties: { vue: S.choix(["moi", "tout"], "moi (défaut : mes fiches + non assignées) ou tout"), jours: S.nombre("Période de l'entonnoir en jours (30, 90 par défaut, 180)") } },
    appeler: async (a) => {
      const user = await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return getBilanFunnel({ userId: user.id, vue: str(a.vue) === "tout" ? "tout" : "moi", jours: nombre(a.jours) ?? 90, montants: isOfficeOrAbove(user.role), finance: canEditFinance(user.role) });
    },
  },
  {
    nom: "tableau_bord.file",
    module: "tableau_bord",
    categorie: "lecture",
    description:
      "File du jour (page /file, ouverte par « Commencer la file » du Bilan) : les leads des listes urgent et à contacter du bilan_funnel, dans le même ordre, un lead une fois, sans les leads archivés, bidon ou désabonnés. Pour chaque lead : pourquoi (raison du Bilan), type de travaux, demande, ville, prochain pas, chronoAppel (premier appel pas encore fait), 3 derniers messages, et les infos d'appel (téléphone, appels sans réponse de suite). Les gestes se font avec les actions existantes : leads.resultatAppel (résultat de l'appel, RDV, rappel, perdu), lead_changer_etape. Rien n'est envoyé par cet outil.",
    schema: { type: "object", properties: { liste: S.choix(["urgent", "aContacter", "tout"], "Liste du Bilan (défaut tout : urgent puis à contacter)"), vue: S.choix(["moi", "tout"], "moi (défaut) ou tout") } },
    appeler: async (a) => {
      const user = await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return fileDuJour({ userId: user.id, vue: str(a.vue) === "tout" ? "tout" : "moi", liste: lireListeFile(str(a.liste)) });
    },
  },
  {
    nom: "tableau_bord.reporterADemain",
    module: "tableau_bord",
    categorie: "interne",
    description: "Reporte une tâche (todoId d'un élément « todo » de tableau_de_bord) à demain 9 h, heure de Québec. N'envoie rien.",
    schema: { type: "object", properties: { todoId: S.id("Tâche") }, required: ["todoId"] },
    appeler: (a) => reporterADemain(str(a.todoId)),
  },
  {
    nom: "tableau_bord.marquerAvisLus",
    module: "tableau_bord",
    categorie: "interne",
    description: "Marque des avis du système comme lus (ids de avisInfo ou des éléments « todo » de tableau_de_bord) : ils se ferment (rouvrables). Les tâches créées par une personne ne sont jamais touchées.",
    schema: { type: "object", properties: { ids: S.liste("Ids des avis") }, required: ["ids"] },
    appeler: (a) => marquerAvisLus(liste(a.ids)),
  },
  {
    nom: "tableau_bord.reglerSeuils",
    module: "tableau_bord",
    categorie: "interne",
    description: `Règle les délais (jours) au-delà desquels une fiche « traîne » dans son étape. Étapes réglables : ${Object.keys(SEUILS_DEFAUT).join(", ")}. Les étapes absentes reprennent leur délai par défaut (${JSON.stringify(SEUILS_DEFAUT)}). RDV booké, Pas sûr et Plus tard suivent leur date (RDV, rappel).`,
    schema: { type: "object", properties: { seuils: S.objet("{ ETAPE: jours } (0 à 365)") }, required: ["seuils"] },
    appeler: (a) => {
      const o = (a.seuils && typeof a.seuils === "object" ? a.seuils : {}) as Record<string, unknown>;
      const propre: Record<string, number> = {};
      for (const [k, v] of Object.entries(o)) propre[k] = nombre(v) ?? NaN;
      return reglerSeuilsTraine(propre);
    },
  },
  {
    nom: "tableau_bord.cadences",
    module: "tableau_bord",
    categorie: "lecture",
    description: "Délais des relances automatiques (jours après l'envoi) : lead = nouveau lead (3 relances, défaut 2/4/7), soumission = soumission envoyée (défaut 2/5/10) ; filet = tâche de suivi créée chaque matin pour une fiche qui traîne sans rien de prévu (rien n'est envoyé au client).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return lireCadences(await getOrgId());
    },
  },
  {
    nom: "tableau_bord.reglerCadences",
    module: "tableau_bord",
    categorie: "interne",
    description: "Règle les délais des relances automatiques et le filet de suivi. lead et soumission : trois entiers de 1 à 60, en ordre croissant (jours après l'envoi). Vaut pour les séquences planifiées APRÈS le changement. filet : true (défaut) = une tâche de suivi par fiche qui traîne sans rien de prévu, chaque matin. Admin seulement ; rien n'est envoyé.",
    schema: {
      type: "object",
      properties: { lead: { type: "array", items: { type: "number" }, description: "[j1, j2, j3] nouveau lead" }, soumission: { type: "array", items: { type: "number" }, description: "[j1, j2, j3] soumission envoyée" }, filet: S.bool("Filet de suivi actif") },
      required: ["lead", "soumission"],
    },
    appeler: (a) => reglerCadences({ lead: (Array.isArray(a.lead) ? a.lead : []).map((x) => nombre(x) ?? NaN), soumission: (Array.isArray(a.soumission) ? a.soumission : []).map((x) => nombre(x) ?? NaN), filet: a.filet === undefined || a.filet === null ? true : booleen(a.filet) }),
  },
];
