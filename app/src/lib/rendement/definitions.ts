/**
 * L7-01 / L7-02 — Définitions des chiffres de la page Rendement, en mots (info-bulles des tuiles et description de la
 * lecture MCP `rendement.lire`). Un seul texte pour l'écran et pour Claude. Les formules sont dans indicateurs.ts.
 */

export const DEFINITIONS = {
  periode:
    "Période : jours de Québec, de 0 h au dernier jour inclus (7 j, 30 j, 90 j ou 12 mois glissants finissant aujourd'hui) ; comparaison avec la période précédente de même longueur.",
  cohorte: "Mode cohorte : les leads CRÉÉS dans la période, suivis jusqu'à aujourd'hui.",
  leadValide:
    "Lead valide : lead de l'entreprise créé dans la période, non archivé, non bidon (essai, sollicitation, nom illisible) et pas un prospect de la prospection (permis, registre RBQ).",
  source:
    "Source d'un lead (une seule) : la touche retenue (dernier contact de la période) sinon formulaire de pub Meta, puis visite du site reliée (canal de la visite), puis source saisie (SoumissionRénovation, porte-à-porte, référence, téléphone…) ; client déjà servi (projet signé avant le lead) = « Client répété » ; sinon « Non attribué ».",
  depense:
    "Dépense : pubs Meta et Google Ads (jours du compte pub dans la période), prix des leads SoumissionRénovation achetés de la période, commissions du porte-à-porte calculées dans la période (hors annulées) et dépenses saisies à la main (pancartes, salon…). Le total ne compte que les sources payantes.",
  leads: "Leads valides : nombre de leads valides créés dans la période.",
  coutParLead: "Coût par lead : dépense ÷ leads valides. Sans dépense connue : « — (dépense inconnue) », jamais 0 $.",
  rdv: "RDV obtenus : leads valides passés par « RDV booké » (historique), ou dont l'étape actuelle est au-delà, ou qui ont un rendez-vous non annulé.",
  tauxRdv: "Taux de RDV : RDV obtenus ÷ leads valides. Sur moins de 5 leads, affiché en fraction (« 2 / 3 »).",
  soumissions: "Soumissions envoyées : leads valides ayant au moins une soumission envoyée au client (brouillons annulés exclus).",
  contrats: "Contrats signés : leads valides ayant au moins une soumission signée (en ligne ou papier).",
  tauxConclusion: "Taux de conclusion : contrats signés ÷ soumissions envoyées.",
  coutParContrat: "Coût par contrat : dépense ÷ contrats signés.",
  valeurSignee: "Valeur signée : somme avant taxes des soumissions signées de ces leads.",
  rendement: "Rendement : valeur signée ÷ dépense (« 1 $ dépensé = X $ signés »).",
  margePrevue: "Marge prévue : (ventes − coût prévu) ÷ ventes, sur les seuls projets signés qui ont un budget interne (« n / N projets budgétés »).",
} as const;

/** Description de la lecture MCP `rendement.lire` : les définitions mot pour mot. */
export const DESCRIPTION_LECTURE = [
  "Page Rendement, onglet Sources (/rendement) : de la dépense au contrat signé, une ligne par source + total + total de la période précédente, encart « À regarder » (3 constats au plus), dernière synchro des pubs, dépenses saisies à la main de la période. Montants pour l'équipe seulement, jamais dans un message au client.",
  ...Object.values(DEFINITIONS),
].join(" ");
