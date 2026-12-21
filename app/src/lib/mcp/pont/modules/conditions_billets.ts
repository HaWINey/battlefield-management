/**
 * Pont MCP — vague 22 : conditions du début des travaux (L9-10, lib/projects/conditions-debut*.ts) et billets de
 * transport / de pesée (L9-09, lib/terrassement/billets*.ts). Voir modules/leads.ts pour le modèle. Aucun outil dédié
 * (plafond atteint). Module « projets » (fonction du forfait des projets).
 * Conditions : INTERNES, avertissent seulement (rien n'est bloqué), aucun appel à Info-Excavation.
 * Billets : saisie interne ; le rattachement à une facture fournisseur (et le détachement) passe par l'approbation de l'admin
 * (catégorie argent) même s'il n'écrit AUCUNE écriture comptable.
 */
import { ajouterConditionDebut, ajouterConditionsHabituelles, modifierConditionDebut } from "@/lib/projects/conditions-debut-actions";
import { lireConditionsDebut } from "@/lib/projects/conditions-debut-serveur";
import { STATUTS_CONDITION, TYPES_CONDITION, type EntreeCondition } from "@/lib/projects/conditions-debut";
import { ajouterBillet, billetDepuisRecu, detacherBillet, modifierBillet, propositionBillets, rapprocherBillets } from "@/lib/terrassement/billets-actions";
import { lireBilletsProjet } from "@/lib/terrassement/billets-serveur";
import type { EntreeBillet } from "@/lib/terrassement/billets";
import { rolesPour } from "@/lib/securite/permissions";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { S, booleen, exigerRole, liste, str, type ActionMcp } from "../types";

/** Champs fournis seulement (absent = inchangé ; null ou "" = effacé). */
function champs<T extends object>(a: Record<string, unknown>, cles: string[]): T {
  const o: Record<string, unknown> = {};
  for (const k of cles) if (a[k] !== undefined) o[k] = a[k] === null ? null : typeof a[k] === "number" ? a[k] : str(a[k]);
  return o as T;
}

const CHAMPS_CONDITION = ["type", "libelle", "statut", "numero", "obtenueLe", "valideJusquau", "organisme", "note", "documentId"];
const CHAMPS_BILLET = ["date", "numero", "vendorId", "materiau", "tonnes", "m3", "provenance", "destination", "sens", "bordereauTraces", "documentId", "note"];

const SCHEMA_CONDITION = {
  type: S.choix(TYPES_CONDITION, "INFO_EXCAVATION, PERMIS (municipal), SOLS_CONTAMINES (Traces Québec) ou AUTRE (avec libelle)"),
  libelle: S.texte("Nom de la condition (AUTRE)"),
  statut: S.choix(STATUTS_CONDITION, "A_FAIRE (défaut), DEMANDEE, OBTENUE, NON_REQUISE"),
  numero: S.texte("N° de demande Info-Excavation, n° de permis ou n° Traces Québec"),
  obtenueLe: S.date("Obtenue le (AAAA-MM-JJ)"),
  valideJusquau: S.date("Fin de validité (AAAA-MM-JJ) : signalée 5 jours avant"),
  organisme: S.texte("Municipalité ou organisme"),
  note: S.texte("Note interne"),
  documentId: S.id("Pièce jointe : document DE CE PROJET (fichiers_crm)"),
};

const SCHEMA_BILLET = {
  date: S.date("Date du billet (AAAA-MM-JJ, requise à l'ajout)"),
  numero: S.texte("N° du billet"),
  vendorId: S.id("Fournisseur (carrière, site de dépôt, camionneur)"),
  materiau: S.texte("Matériau (ex. MG-20, terre, roc)"),
  tonnes: S.nombre("Tonnes métriques"),
  m3: S.nombre("Mètres cubes"),
  provenance: S.texte("Provenance"),
  destination: S.texte("Destination"),
  sens: S.choix(["ENTRANT", "SORTANT"], "ENTRANT = livré au chantier (défaut) ; SORTANT = évacué du chantier"),
  bordereauTraces: S.texte("N° de bordereau Traces Québec (sols contaminés sortants)"),
  documentId: S.id("Photo du billet : document déjà téléversé"),
  note: S.texte("Note interne"),
};

export const ACTIONS_CONDITIONS_BILLETS: ActionMcp[] = [
  // ── L9-10 : conditions du début des travaux ─────────────────────────────────────────────────────
  {
    nom: "projets.conditionsDebut",
    module: "projets",
    categorie: "lecture",
    description:
      "Conditions du début des travaux d'un projet (carte « Avant de commencer » de la fiche) : Info-Excavation (n° de demande, validité), permis municipal, sols contaminés (Traces Québec), autres. Renvoie chaque condition, le résumé (niveau ok / attention / alerte : manquante à 7 jours du début ou chantier en cours, validité échue ou finissant dans 5 jours), si le projet est extérieur, les conditions habituelles pas encore ajoutées et les documents du projet utilisables comme pièce jointe. Avertit seulement : aucun statut n'est bloqué.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      return (await lireConditionsDebut(projectId)) ?? { ok: false, error: "Projet introuvable." };
    },
  },
  {
    nom: "projets.conditionDebutAjouter",
    module: "projets",
    categorie: "interne",
    description: "Ajoute une condition du début des travaux à un projet (ex. Info-Excavation obtenue, n° 20261234, valide jusqu'au 2027-01-15). Interne ; rien n'est envoyé, aucun service externe appelé.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), ...SCHEMA_CONDITION }, required: ["projectId", "type"] },
    exemple: { projectId: "…", type: "INFO_EXCAVATION", statut: "OBTENUE", numero: "20261234", obtenueLe: "2026-12-18", valideJusquau: "2027-01-15" },
    appeler: (a) => ajouterConditionDebut(str(a.projectId), champs<EntreeCondition>(a, CHAMPS_CONDITION)),
  },
  {
    nom: "projets.conditionDebutModifier",
    module: "projets",
    categorie: "interne",
    description: "Modifie une condition du début des travaux (seulement les champs donnés ; null efface) ou la retire (retirer: true). Identifiant : projets.conditionsDebut.",
    schema: { type: "object", properties: { conditionId: S.id("Condition"), ...SCHEMA_CONDITION, retirer: S.bool("true = retirer la condition") }, required: ["conditionId"] },
    appeler: (a) => modifierConditionDebut(str(a.conditionId), { ...champs<EntreeCondition>(a, CHAMPS_CONDITION), ...(booleen(a.retirer) ? { retirer: true } : {}) }),
  },
  {
    nom: "projets.conditionsDebutHabituelles",
    module: "projets",
    categorie: "interne",
    description: "Ajoute au projet les conditions habituelles absentes, statut « À faire » : projet extérieur (terrassement, pavage, paysagement ou soumission EXTERIEUR) = Info-Excavation + permis municipal ; sinon permis municipal.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: (a) => ajouterConditionsHabituelles(str(a.projectId)),
  },
  // ── L9-09 : billets de transport et de pesée ────────────────────────────────────────────────────
  {
    nom: "projets.billets",
    module: "projets",
    categorie: "lecture",
    description:
      "Billets de transport et de pesée d'un projet (onglet Travaux) : date, n°, fournisseur, matériau, tonnes, m³, provenance, destination, sens, statut (A_CONFIRMER, CONFIRME, RAPPROCHE), facture rattachée ; totaux par matériau et par sens ; billets SORTANTS sans bordereau Traces Québec quand le projet a une condition « Sols contaminés ». Aucun prix.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      const { billets, totaux, solsContamines, sansBordereau } = await lireBilletsProjet(projectId);
      return { billets, totaux, solsContamines, sansBordereau };
    },
  },
  {
    nom: "projets.billetAjouter",
    module: "projets",
    categorie: "interne",
    description: "Ajoute un billet de transport ou de pesée à un projet (saisi à la main : statut CONFIRME). Interne.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), ...SCHEMA_BILLET }, required: ["projectId", "date"] },
    exemple: { projectId: "…", date: "2026-12-18", numero: "B-4471", vendorId: "…", materiau: "MG-20", tonnes: 24.6, sens: "ENTRANT", provenance: "Carrière" },
    appeler: (a) => ajouterBillet(str(a.projectId), champs<EntreeBillet>(a, CHAMPS_BILLET)),
  },
  {
    nom: "projets.billetDepuisRecu",
    module: "projets",
    categorie: "interne",
    description: "Crée un billet prérempli depuis un reçu du Scanner DÉJÀ LU (n°, date, matériau et tonnes de la ligne en tonnes ; aucun montant repris, aucune nouvelle lecture IA) : statut A_CONFIRMER, photo = document du reçu. Le reçu reste dans la file du Scanner. Confirmer ensuite avec projets.billetModifier (confirmer: true, avec le fournisseur).",
    schema: { type: "object", properties: { projectId: S.id("Projet"), recuScanId: S.id("Reçu du Scanner"), sens: S.choix(["ENTRANT", "SORTANT"], "Sens (défaut ENTRANT)") }, required: ["projectId", "recuScanId"] },
    appeler: (a) => billetDepuisRecu(str(a.projectId), str(a.recuScanId), str(a.sens) || "ENTRANT"),
  },
  {
    nom: "projets.billetModifier",
    module: "projets",
    categorie: "interne",
    description: "Modifie un billet (champs donnés seulement ; null efface), le confirme (confirmer: true) ou le retire (retirer: true). Un billet rattaché à une facture se détache d'abord (projets.billetDetacher).",
    schema: { type: "object", properties: { billetId: S.id("Billet"), ...SCHEMA_BILLET, confirmer: S.bool("true = billet vérifié"), retirer: S.bool("true = retirer le billet") }, required: ["billetId"] },
    appeler: (a) => modifierBillet(str(a.billetId), { ...champs<EntreeBillet>(a, CHAMPS_BILLET), ...(booleen(a.confirmer) ? { confirmer: true } : {}), ...(booleen(a.retirer) ? { retirer: true } : {}) }),
  },
  {
    nom: "projets.billetsProposition",
    module: "projets",
    categorie: "lecture",
    description: "Rapprochement PROPOSÉ pour une facture fournisseur : billets non rattachés du même fournisseur datés dans les 45 jours avant la facture, billets déjà rattachés, tonnes des billets, tonnes facturées (lignes en tonnes) et écart (signalé au-delà de 0,5 t et 2 %). N'écrit rien.",
    schema: { type: "object", properties: { billId: S.id("Facture fournisseur") }, required: ["billId"] },
    appeler: (a) => propositionBillets(str(a.billId)),
  },
  {
    nom: "projets.billetsRapprocher",
    module: "projets",
    categorie: "argent",
    description: "Rattache des billets (même fournisseur, non rattachés) à une facture fournisseur : statut RAPPROCHE. LIEN seulement : aucune écriture comptable, aucun montant changé. Renvoie l'écart en tonnes. Voir projets.billetsProposition.",
    schema: { type: "object", properties: { billId: S.id("Facture fournisseur"), billetIds: S.liste("Billets à rattacher") }, required: ["billId", "billetIds"] },
    appeler: (a) => rapprocherBillets(str(a.billId), liste(a.billetIds)),
  },
  {
    nom: "projets.billetDetacher",
    module: "projets",
    categorie: "argent",
    description: "Détache un billet de sa facture fournisseur (il redevient CONFIRME). Aucune écriture comptable.",
    schema: { type: "object", properties: { billetId: S.id("Billet") }, required: ["billetId"] },
    appeler: (a) => detacherBillet(str(a.billetId)),
  },
];
