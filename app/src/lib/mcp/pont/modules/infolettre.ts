/**
 * Pont MCP — module Infolettre (app/(app)/marketing-analyse/infolettre/actions.ts, actions INTERNES seulement ;
 * les pages publiques app/infolettre/ sont exclues). Voir modules/leads.ts pour le modèle.
 * L'infolettre part AUTOMATIQUEMENT le mardi 9 h (3 éditions) sauf si le numéro est bloqué ou l'infolettre en pause :
 * tout ce qui peut rétablir un envoi automatique est « sortant ».
 */
import { actionBloquer, actionDebloquer, actionPause, actionPreparer, actionTest } from "@/app/(app)/marketing-analyse/infolettre/actions";
import { S, exigerRole, str, type ActionMcp } from "../types";

export const ACTIONS_INFOLETTRE: ActionMcp[] = [
  {
    nom: "infolettre.etat",
    module: "infolettre",
    outil: "infolettre_etat",
    categorie: "lecture",
    description:
      "État de l'infolettre hebdomadaire : active ou en pause, prochaine préparation, PROCHAIN numéro (statut Prête/Bloquée, envoi prévu, contrôles automatiques, sujets : projet, recette, conseil, mise en page), abonnés par édition, derniers numéros envoyés avec ouvertures / clics / désabonnements, et désabonnés récents.",
    schema: { type: "object", properties: { historique: S.nombre("Nombre de numéros envoyés à inclure (défaut 5, max 15)") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { exigerFonctionActive } = await import("@/lib/acces/droits");
      await exigerFonctionActive("infolettre");
      const { chargerStatsInfolettre } = await import("@/lib/infolettre/stats");
      const s = await chargerStatsInfolettre();
      const n = Math.min(Math.max(Math.round(Number(a.historique) || 5), 1), 15);
      const compact = (x: NonNullable<typeof s.prochain>) => ({ ...x, liens: x.liens.slice(0, 10) });
      return {
        active: s.active,
        prochainePreparation: s.prochainePreparation,
        prochain: s.prochain ? compact(s.prochain) : null,
        prochaineMiseEnPage: s.prochaineMise,
        abonnes: s.abonnes,
        totaux: s.totaux,
        historique: s.historique.slice(0, n).map(compact),
        desabonnes: { total: s.desabonnes.length, recents: s.desabonnes.slice(0, 15) },
      };
    },
  },
  {
    nom: "infolettre.bloquer",
    module: "infolettre",
    categorie: "interne",
    description: "Bloque un numéro d'infolettre pas encore parti : il ne sera PAS envoyé (raison journalisée). Pour l'id : infolettre.etat → prochain.id.",
    schema: { type: "object", properties: { id: S.id("Numéro d'infolettre") }, required: ["id"] },
    appeler: (a) => actionBloquer(str(a.id)),
  },
  {
    nom: "infolettre.debloquer",
    module: "infolettre",
    categorie: "sortant",
    description: "Débloque un numéro bloqué : il redevient Prêt et son ENVOI AUTOMATIQUE à tous les abonnés (3 éditions) est replanifié à l'heure prévue. Refusé si les contrôles ont trouvé des problèmes ou si l'heure est passée.",
    schema: { type: "object", properties: { id: S.id("Numéro d'infolettre") }, required: ["id"] },
    appeler: (a) => actionDebloquer(str(a.id)),
  },
  {
    nom: "infolettre.mettreEnPause",
    module: "infolettre",
    categorie: "interne",
    description: "Met l'infolettre EN PAUSE : plus aucune préparation ni envoi automatique jusqu'à infolettre.reprendre.",
    schema: { type: "object", properties: {} },
    appeler: () => actionPause(true),
  },
  {
    nom: "infolettre.reprendre",
    module: "infolettre",
    categorie: "sortant",
    description: "Sort l'infolettre de la pause : la préparation (IA) et l'ENVOI AUTOMATIQUE du mardi 9 h à tous les abonnés reprennent.",
    schema: { type: "object", properties: {} },
    appeler: () => actionPause(false),
  },
  {
    nom: "infolettre.preparerMaintenant",
    module: "infolettre",
    categorie: "sortant",
    description:
      "IA PAYANTE : refait tout de suite le prochain numéro avec de nouveaux textes. L'ancien numéro non envoyé est SUPPRIMÉ avec son envoi planifié ; le nouveau est Prêt et part AUTOMATIQUEMENT à l'heure prévue (sauf blocage). Refusé si le numéro de la semaine est déjà parti.",
    schema: { type: "object", properties: {} },
    appeler: () => actionPreparer(),
  },
  {
    nom: "infolettre.envoyerTest",
    operateurSeulement: true,
    module: "infolettre",
    categorie: "sortant",
    description: "Envoie les 3 éditions d'un numéro (Clients, Partenaires, Sous-traitants) en TEST à l'adresse de l'admin seulement (sujets « [TEST …] »), sans suivi. Aucun abonné ne le reçoit.",
    schema: { type: "object", properties: { id: S.id("Numéro d'infolettre") }, required: ["id"] },
    appeler: (a) => actionTest(str(a.id)),
  },
];
