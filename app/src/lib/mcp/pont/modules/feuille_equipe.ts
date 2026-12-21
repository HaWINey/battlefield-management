/**
 * Pont MCP — feuille de temps d'équipe (L9-07, vague 21) : lib/terrain/feuille-equipe-actions.ts et
 * lib/terrain/feuille-equipe-serveur.ts. Voir modules/leads.ts pour le modèle. Aucun outil dédié (plafond atteint).
 * Tout est INTERNE : rien n'est envoyé à personne, aucun pointage n'est créé ni modifié (la paie reste le pointage).
 * Aucun prix ni coût : heures, quantités et taux en unités par heure-personne.
 */
import { approuverFeuilleEquipe, enregistrerFeuilleEquipe, soumettreFeuilleEquipe } from "@/lib/terrain/feuille-equipe-actions";
import { lireFeuille, listerFeuilles } from "@/lib/terrain/feuille-equipe-serveur";
import { ecarts, tauxParTache, type LigneFeuille } from "@/lib/terrain/feuille-equipe";
import { S, exigerRole, str, strOu, type ActionMcp } from "../types";

const LIGNES = {
  type: "array",
  description:
    "Feuille COMPLÈTE (remplace toutes les lignes ; relire avec feuille-equipe.lire et fusionner). HEURES : { type:\"HEURES\", resourceId (employé) OU userId (compte sans fiche), heures (0 à 24), scheduleTaskId facultatif (tâche du Gantt de CE projet) } ; QUANTITE : { type:\"QUANTITE\", scheduleTaskId, quantite, unite } (une par tâche). Ligne sans heures ou sans quantité = ignorée.",
  items: { type: "object" },
};

/** Lignes reçues du JSON (seuls les champs connus ; la validation complète est celle de l'action). */
function lignes(v: unknown): LigneFeuille[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const n = (y: unknown) => (y == null || y === "" ? null : Number(y));
    return {
      // Type inconnu gardé tel quel : l'action le refuse (« Type de ligne inconnu »).
      type: str(o.type) as LigneFeuille["type"],
      resourceId: strOu(o.resourceId) ?? null,
      userId: strOu(o.userId) ?? null,
      scheduleTaskId: strOu(o.scheduleTaskId) ?? null,
      heures: n(o.heures),
      quantite: n(o.quantite),
      unite: strOu(o.unite) ?? null,
    };
  });
}

export const ACTIONS_FEUILLE_EQUIPE: ActionMcp[] = [
  {
    nom: "feuille-equipe.lire",
    module: "pointage",
    categorie: "lecture",
    description:
      "Feuille de temps d'équipe d'un chantier pour un jour : statut (BROUILLON, SOUMISE, APPROUVEE), chef d'équipe, lignes d'heures par personne (tâche facultative) et quantités posées par tâche ; sans feuille, lignes PROPOSÉES depuis le pointage et le Gantt (prerempli: true). Aussi : tâches du jour, heures pointées, écarts feuille ↔ pointage (> 0,5 h, signalés seulement : le pointage reste la paie) et rythme du jour par tâche (unités par heure-personne) à côté du taux de l'estimation. Terrain : chantier où il est affecté ce jour-là seulement.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), jour: S.date("Jour AAAA-MM-JJ (heure de Québec)") }, required: ["projectId", "jour"] },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE", "CHARGE_PROJET", "FIELD");
      const v = await lireFeuille(user, str(a.projectId), str(a.jour));
      return { ...v, ecarts: ecarts(v.lignes, v.pointages), rythme: tauxParTache(v.lignes, v.taches) };
    },
  },
  {
    nom: "feuille-equipe.lister",
    module: "pointage",
    categorie: "lecture",
    description: "Feuilles d'équipe d'une période (62 jours au plus), pour le bureau : jour, chantier, statut, chef, total d'heures, quantités. Filtres : statut (SOUMISE = à approuver), projectId.",
    schema: {
      type: "object",
      properties: { du: S.date("Premier jour AAAA-MM-JJ"), au: S.date("Dernier jour AAAA-MM-JJ"), statut: S.choix(["BROUILLON", "SOUMISE", "APPROUVEE"], "Statut"), projectId: S.id("Projet") },
      required: ["du", "au"],
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      return listerFeuilles({ du: str(a.du), au: str(a.au), statut: strOu(a.statut) ?? null, projectId: strOu(a.projectId) ?? null });
    },
  },
  {
    nom: "feuille-equipe.enregistrer",
    module: "pointage",
    categorie: "interne",
    description:
      "Crée ou remplace la feuille d'équipe d'un chantier pour un jour (heures de chaque membre, quantités posées par tâche, note). chefId (compte membre) : bureau seulement ; défaut = la personne qui crée la feuille. Refusé si la feuille est approuvée. Ne touche pas au pointage.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), jour: S.date("Jour AAAA-MM-JJ (heure de Québec)"), chefId: S.id("Chef d'équipe (utilisateur)"), note: S.texte("Note de la journée"), lignes: LIGNES }, required: ["projectId", "jour", "lignes"] },
    exemple: {
      projectId: "<projet>",
      jour: "2026-12-21",
      note: "Pluie en après-midi",
      lignes: [
        { type: "HEURES", resourceId: "<employé>", heures: 8, scheduleTaskId: "<tâche pavé>" },
        { type: "HEURES", resourceId: "<employé 2>", heures: 7.5, scheduleTaskId: "<tâche pavé>" },
        { type: "QUANTITE", scheduleTaskId: "<tâche pavé>", quantite: 42, unite: "m²" },
      ],
    },
    appeler: (a) =>
      enregistrerFeuilleEquipe({ projectId: str(a.projectId), jour: str(a.jour), chefId: strOu(a.chefId) ?? null, note: a.note === undefined ? undefined : a.note === null ? null : str(a.note), lignes: lignes(a.lignes) }),
  },
  {
    nom: "feuille-equipe.soumettre",
    module: "pointage",
    categorie: "interne",
    description: "Le chef d'équipe (ou le bureau) envoie la feuille au bureau pour approbation (statut SOUMISE). Rien n'est envoyé à l'extérieur.",
    schema: { type: "object", properties: { feuilleId: S.id("Feuille d'équipe") }, required: ["feuilleId"] },
    appeler: (a) => soumettreFeuilleEquipe(str(a.feuilleId)),
  },
  {
    nom: "feuille-equipe.approuver",
    module: "pointage",
    categorie: "interne",
    description:
      "Bureau : approuve la feuille (verrouillée). Ses quantités et heures par tâche alimentent l'observation de productivité des tâches issues d'une estimation et pas encore terminées (taux réels de la bibliothèque). Le pointage (paie) ne change pas.",
    schema: { type: "object", properties: { feuilleId: S.id("Feuille d'équipe") }, required: ["feuilleId"] },
    appeler: (a) => approuverFeuilleEquipe(str(a.feuilleId)),
  },
];
