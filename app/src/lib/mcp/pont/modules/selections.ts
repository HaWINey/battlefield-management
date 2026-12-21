/**
 * Pont MCP — feuille de sélections d'un projet (lot 8, L8-02, côté bureau) : app/(app)/projets/selections-actions.ts et
 * lib/projects/selections-donnees.ts. Voir modules/leads.ts pour le modèle. Aucun outil dédié (plafond atteint).
 * Tout est INTERNE : rien n'est envoyé ni montré au client. Supprimer = `suppression` (approbation de l'admin).
 * Montants (allocation, coût réel, écart) : rôles des finances seulement.
 */
import { creerSelectionProjet, modifierSelectionProjet, statutSelectionProjet, supprimerSelectionProjet } from "@/app/(app)/projets/selections-actions";
import { listerSelections } from "@/lib/projects/selections-donnees";
import { STATUTS_SELECTION, type ChampsSelection } from "@/lib/projects/selections";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { rolesPour } from "@/lib/securite/permissions";
import { canEditFinance } from "@/lib/session";
import { S, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";

const CHAMPS = {
  titre: S.texte("Ce que le client doit choisir (ex. : Céramique de la douche)"),
  piece: S.texte("Pièce (ex. : Salle de bain) ; null = aucune"),
  allocation: S.nombre("Allocation = budget prévu pour ce choix, AVANT taxes ($) ; rôles des finances ; null = aucune"),
  dateLimite: S.date("Date limite saisie AAAA-MM-JJ ; null = calculée depuis la tâche du Gantt liée"),
  delaiCommandeJours: S.nombre("Délai de commande en jours avant le début de la tâche liée (défaut 14)"),
  statut: S.choix(STATUTS_SELECTION, "Statut"),
  choix: S.texte("Ce que le client a choisi (texte libre)"),
  coutReel: S.nombre("Coût réel du choix, avant taxes ($) ; rôles des finances"),
  scheduleTaskId: S.id("Tâche du Gantt de CE projet qui a besoin de ce choix ; null = aucune"),
  shoppingItemId: S.id("Article de la liste d'achat de CE projet ; null = aucun"),
  note: S.texte("Note interne"),
  ordre: S.nombre("Ordre d'affichage"),
};

const CLES = ["titre", "piece", "allocation", "dateLimite", "delaiCommandeJours", "statut", "choix", "coutReel", "scheduleTaskId", "shoppingItemId", "note", "ordre"] as const;
const NOMBRES = new Set(["allocation", "delaiCommandeJours", "coutReel", "ordre"]);

/** Champs présents seulement (null = vider ; absent = inchangé). */
function champs(a: Record<string, unknown>): ChampsSelection {
  const c: Record<string, unknown> = {};
  for (const k of CLES) {
    if (!(k in a) || a[k] === undefined) continue;
    if (a[k] === null) c[k] = null;
    else c[k] = NOMBRES.has(k) ? nombre(a[k]) ?? null : str(a[k]);
  }
  return c as ChampsSelection;
}

export const ACTIONS_SELECTIONS: ActionMcp[] = [
  {
    nom: "selections.lister",
    module: "projets",
    categorie: "lecture",
    description:
      "Feuille de sélections d'un projet (ce que le client doit encore choisir, pour quand, avec quel budget) : par sélection, titre, pièce, statut (A_CHOISIR, PROPOSE, CHOISI, COMMANDE), choix noté, date limite (saisie, sinon début de la tâche du Gantt liée moins le délai de commande) et sa source, urgence (retard = date passée et encore à choisir ; bientot = 7 jours ou moins), tâche du Gantt et article de la liste d'achat liés ; allocation, coût réel et écart (coût − allocation) pour les rôles des finances seulement. Résumé : à choisir, en retard, bientôt, écart total.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      return listerSelections(projectId, { finance: canEditFinance(user.role) });
    },
  },
  {
    nom: "selections.creer",
    module: "projets",
    categorie: "interne",
    description:
      "Ajoute une sélection à la feuille d'un projet. Depuis la liste d'achat : donner shoppingItemId (titre, tâche liée et date de commande au plus tard repris de l'article s'ils manquent ; allocation = montant estimé pour les rôles des finances). Rien n'est envoyé au client.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), ...CHAMPS }, required: ["projectId"] },
    exemple: { projectId: "<projet>", titre: "Céramique de la douche", piece: "Salle de bain", allocation: 1800, scheduleTaskId: "<tâche céramique>", delaiCommandeJours: 21 },
    appeler: (a) => creerSelectionProjet(str(a.projectId), champs(a)),
  },
  {
    nom: "selections.modifier",
    module: "projets",
    categorie: "interne",
    description: "Modifie une sélection (seulement les champs donnés ; null vide un champ). Montants : rôles des finances.",
    schema: { type: "object", properties: { id: S.id("Sélection"), ...CHAMPS }, required: ["id"] },
    appeler: (a) => modifierSelectionProjet(str(a.id), champs(a)),
  },
  {
    nom: "selections.statut",
    module: "projets",
    categorie: "interne",
    description: "Change le statut d'une sélection : A_CHOISIR → PROPOSE (proposé au client) → CHOISI → COMMANDE (retours permis). choix (texte) noté en même temps si donné. Suivi interne : rien n'est envoyé au client.",
    schema: { type: "object", properties: { id: S.id("Sélection"), statut: S.choix(STATUTS_SELECTION, "Nouveau statut"), choix: S.texte("Ce que le client a choisi (facultatif)") }, required: ["id", "statut"] },
    appeler: (a) => statutSelectionProjet(str(a.id), str(a.statut), a.choix === undefined ? undefined : strOu(a.choix) ?? null),
  },
  {
    nom: "selections.supprimer",
    module: "projets",
    categorie: "suppression",
    description: "Supprime une sélection de la feuille du projet (approbation de l'admin).",
    schema: { type: "object", properties: { id: S.id("Sélection") }, required: ["id"] },
    appeler: (a) => supprimerSelectionProjet(str(a.id)),
  },
];
