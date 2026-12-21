/**
 * Pont MCP — module Rendement (app/(app)/rendement, lib/rendement ; L7-02, L7-08). Voir modules/leads.ts pour le modèle.
 *  - lecture `rendement.lire` : les mêmes données que l'onglet Sources de la page /rendement (organisation du jeton) ;
 *  - actions : dépenses marketing saisies à la main (pancartes, salon…) : ajouter / modifier (internes), supprimer
 *    (catégorie suppression → approbation de l'admin). Ce ne sont PAS des écritures comptables.
 * Sans outil dédié : passe par executer_action_crm.
 */
import { depenseAjouter, depenseModifier, depenseSupprimer } from "@/app/(app)/rendement/actions";
import { getOrgId } from "@/lib/organisation/contexte";
import { lirePeriodeRendement, periodeGlissante } from "@/lib/rendement/periode";
import { lireSources } from "@/lib/rendement/lecture";
import { DESCRIPTION_LECTURE } from "@/lib/rendement/definitions";
import { SOURCES_DEPENSE } from "@/lib/rendement/depenses";
import { S, exigerRole, str, type ActionMcp } from "../types";

const PERIODES = ["7", "30", "90", "12m"] as const;
const CHAMPS_DEPENSE = {
  source: S.texte(`Source : ${SOURCES_DEPENSE.join(", ")} ; ou « Autre : … » (ex. « Autre : Salon de l'habitation »)`),
  montant: S.nombre("Montant AVANT TAXES ($)"),
  date: S.date("Jour de la dépense AAAA-MM-JJ (heure de Québec), ou AAAA-MM pour le 1er du mois ; jamais dans le futur"),
  note: S.texte("Note (facultative)"),
};

/** Copie les champs de dépense présents dans les arguments (absents = inchangés à la modification). */
const champs = (a: Record<string, unknown>) => {
  const o: Record<string, unknown> = {};
  for (const k of Object.keys(CHAMPS_DEPENSE)) if (a[k] !== undefined && a[k] !== null) o[k] = a[k];
  return o;
};

export const ACTIONS_RENDEMENT: ActionMcp[] = [
  {
    nom: "rendement.lire",
    module: "rendement",
    categorie: "lecture",
    description: `${DESCRIPTION_LECTURE} Arguments : periode = 7, 30 (défaut), 90 ou 12m.`,
    schema: { type: "object", properties: { periode: S.choix(PERIODES, "7, 30 (défaut), 90 ou 12m (12 mois)") } },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return lireSources(await getOrgId(), periodeGlissante(lirePeriodeRendement(str(a.periode))));
    },
  },
  {
    nom: "rendement.depenseAjouter",
    module: "rendement",
    categorie: "interne",
    description:
      "Ajoute une dépense marketing saisie à la main (pancartes, salon, Kijiji, imprimés…) : elle compte dans le coût par lead, par RDV et par contrat de sa source (page Rendement). Ce n'est PAS une écriture comptable (rien dans la comptabilité). Rien n'est envoyé.",
    schema: { type: "object", properties: CHAMPS_DEPENSE, required: ["source", "montant", "date"] },
    exemple: { source: "Autre : Salon de l'habitation", montant: 450, date: "2026-12-10", note: "Kiosque 3 jours" },
    appeler: (a) => depenseAjouter(champs(a)),
  },
  {
    nom: "rendement.depenseModifier",
    module: "rendement",
    categorie: "interne",
    description: "Modifie une dépense saisie à la main (id de depensesManuelles de rendement.lire). Les champs absents gardent leur valeur. Pas une écriture comptable ; rien n'est envoyé.",
    schema: { type: "object", properties: { id: S.id("Dépense"), ...CHAMPS_DEPENSE }, required: ["id"] },
    appeler: (a) => depenseModifier(str(a.id), champs(a)),
  },
  {
    nom: "rendement.depenseSupprimer",
    module: "rendement",
    categorie: "suppression",
    description: "Supprime (corbeille douce) une dépense saisie à la main : elle ne compte plus dans le coût de sa source. Demande l'approbation de l'admin.",
    schema: { type: "object", properties: { id: S.id("Dépense") }, required: ["id"] },
    appeler: (a) => depenseSupprimer(str(a.id)),
  },
];
