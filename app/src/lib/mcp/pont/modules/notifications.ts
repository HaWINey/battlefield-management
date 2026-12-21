/**
 * Cloche des notifications (2026-12-13). Source : app/(app)/notifications/actions.ts. Chacun ne voit que LES SIENNES
 * (l'utilisateur du jeton). Rien n'est envoyé.
 */
import { lireNotifications, marquerNotificationsLues, reglerNotifications } from "@/app/(app)/notifications/actions";
import { TYPES_NOTIF } from "@/lib/notifications/cloche-regles";
import { S, liste, type ActionMcp } from "../types";

export const ACTIONS_NOTIFICATIONS: ActionMcp[] = [
  {
    nom: "notifications.lire",
    module: "notifications",
    categorie: "lecture",
    description: "Mes notifications (la cloche du CRM) : nombre de non lues et les 40 dernières (type alerte / lead / tache, titre, détail, lien vers la fiche, lue ou non, date), plus les types que j'ai coupés.",
    schema: { type: "object", properties: {} },
    appeler: () => lireNotifications(),
  },
  {
    nom: "notifications.marquerLues",
    module: "notifications",
    categorie: "interne",
    description: "Marque mes notifications lues : toutes (sans ids) ou celles de `ids` (voir notifications.lire). Rien n'est supprimé ni envoyé.",
    schema: { type: "object", properties: { ids: S.liste("Identifiants des notifications (vide = toutes)") } },
    appeler: (a) => { const ids = liste(a.ids); return marquerNotificationsLues(ids.length ? ids : undefined); },
  },
  {
    nom: "notifications.regler",
    module: "notifications",
    categorie: "interne",
    description: `Règle les types de notification que je ne veux PAS dans ma cloche (remplace la liste). Types : ${TYPES_NOTIF.join(", ")}. Liste vide = tout recevoir. Ne change pas les textos d'alerte.`,
    schema: { type: "object", properties: { coupes: S.liste("Types à couper") }, required: ["coupes"] },
    appeler: (a) => reglerNotifications(liste(a.coupes)),
  },
];
