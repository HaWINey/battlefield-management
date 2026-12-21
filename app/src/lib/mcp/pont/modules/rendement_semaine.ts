/**
 * Pont MCP — onglet « Semaine » de la page Rendement (L7-05, app/(app)/rendement/onglet-semaine.tsx).
 * Voir modules/leads.ts pour le modèle.
 *  - lecture : les mêmes chiffres que l'écran (lib/rendement/semaine.ts `lireSemaine`), entreprise du jeton (getOrgId) ;
 *  - actions (interne, admins) : régler les cibles, noter « La correction de la semaine ». Rien n'est envoyé.
 * Importé par catalogue.ts (ACTIONS_RENDEMENT_SEMAINE).
 */
import { noterCorrection, reglerCibles } from "@/app/(app)/rendement/actions-semaine";
import { getOrgId } from "@/lib/organisation/contexte";
import { CIBLES_DEPART, INDICATEURS_BIENTOT, INDICATEURS_SEMAINE, LONGUEUR_MAX_CORRECTION, lireSemaine } from "@/lib/rendement/semaine";
import { canEditFinance } from "@/lib/session";
import { S, exigerRole, nombre, str, type ActionMcp } from "../types";

const DEFINITIONS = INDICATEURS_SEMAINE.map((d) => `${d.cle} (${d.libelle}, bloc ${d.bloc}, ${d.sens === "haut" ? "plus haut = mieux" : "plus bas = mieux"}) : ${d.definition}`).join(" ");

export const ACTIONS_RENDEMENT_SEMAINE: ActionMcp[] = [
  {
    nom: "rendement.semaine",
    module: "rendement_semaine",
    categorie: "lecture",
    description:
      "Tableau de bord HEBDOMADAIRE du propriétaire (page /rendement?onglet=semaine) : mêmes chiffres que l'écran. Semaine = lundi 0 h → lundi suivant 0 h, heure de Québec ; decalage 0 = semaine en cours (pas finie), -1 = semaine précédente complète (défaut), -2 = celle d'avant, etc. Mode ACTIVITÉ : on compte ce qui est ARRIVÉ dans la semaine (un contrat signé cette semaine compte cette semaine même si le lead est ancien). " +
      "Pour chaque indicateur : semaine (valeur + texte ; un taux sur moins de 5 éléments s'affiche « 2 / 3 »), precedentes (valeurs des 4 semaines d'avant, null = semaine sans donnée), moyenne (des 4 semaines d'avant qui ont une valeur), cible (depart = cible de départ jamais réglée), atteinte, tendance (« mieux » / « moins bien » / « pareil » vs la moyenne, selon le sens). Indicateurs instantane = valeur d'aujourd'hui, sans moyenne. " +
      `Blocs leads et vente ; bloc argent seulement pour un rôle finance (sinon null) ; ${INDICATEURS_BIENTOT.join(" et ")} : « bientôt ». Montants hors taxes (comptes clients : soldes taxes comprises). correction = « La correction de la semaine » notée par l'admin. ` +
      `Cibles de départ : ${JSON.stringify(CIBLES_DEPART)}. Définitions : ${DEFINITIONS}`,
    schema: { type: "object", properties: { decalage: S.nombre("Semaine : 0 = en cours, -1 = précédente complète (défaut), -2… (jusqu'à -104)") } },
    appeler: async (a) => {
      const user = await exigerRole("SUPERADMIN", "ADMIN", "OFFICE", "COMPTABLE");
      return lireSemaine(await getOrgId(), { decalage: nombre(a.decalage) ?? -1, avecArgent: canEditFinance(user.role) });
    },
  },
  {
    nom: "rendement.reglerCibles",
    module: "rendement_semaine",
    categorie: "interne",
    description: `Règle les cibles de l'onglet Semaine de Rendement (admins). cibles = { indicateur: nombre } (même unité que l'écran : % de 0 à 100, minutes, jours, $, semaines) ; null retire la cible. Les autres cibles sont gardées ; une cible jamais réglée reste la cible de départ. Indicateurs : ${INDICATEURS_SEMAINE.map((d) => d.cle).join(", ")}. Rien n'est envoyé.`,
    schema: { type: "object", properties: { cibles: S.objet("{ indicateur: nombre ou null }, ex. { \"tauxRdv\": 65, \"delaiAppel\": 5 }") }, required: ["cibles"] },
    exemple: { cibles: { tauxRdv: 65, delaiAppel: 5 } },
    appeler: (a) => reglerCibles((a.cibles && typeof a.cibles === "object" && !Array.isArray(a.cibles) ? a.cibles : {}) as Record<string, unknown>),
  },
  {
    nom: "rendement.noterCorrection",
    module: "rendement_semaine",
    categorie: "interne",
    description: `Note « La correction de la semaine » (une phrase, ${LONGUEUR_MAX_CORRECTION} caractères au plus) pour une semaine : semaine = clé AAAA-Www (champ semaine.cle de rendement.semaine, ex. 2026-W50). texte vide = effacer. Admins ; rien n'est envoyé.`,
    schema: { type: "object", properties: { semaine: S.texte("Clé de la semaine AAAA-Www"), texte: S.texte("Une phrase (vide = effacer)") }, required: ["semaine"] },
    appeler: (a) => noterCorrection(str(a.semaine), str(a.texte)),
  },
];
