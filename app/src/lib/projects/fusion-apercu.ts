/**
 * Mise en forme de l'APERÇU de la fusion de projets pour la fenêtre de la fiche projet
 * (app/(app)/projets/[id]/fusion-dialogue.tsx). Logique pure : le moteur (lib/projects/fusion.ts) n'est pas touché.
 */
import { formatCAD, formatDateQuebec, formatJour } from "@/lib/utils";
import type { ResultatFusion } from "./fusion";

export type ApercuFusionOk = Extract<ResultatFusion, { ok: true }>;

/** Libellés lisibles des tables du moteur (COLONNES_PROJET). Table inconnue : son nom brut. */
export const LIBELLES_TABLES: Record<string, string> = {
  Quote: "soumissions",
  Folder: "dossiers",
  Document: "documents",
  Activity: "lignes de chronologie",
  ScheduleTask: "tâches du Gantt",
  Todo: "à-faire",
  Reminder: "rappels",
  DailyLog: "journaux de chantier",
  TimeClockEntry: "pointages",
  ChangeOrder: "avenants",
  CostCode: "codes de coût",
  BudgetItem: "postes de budget",
  PurchaseOrder: "bons de commande",
  PunchListItem: "déficiences",
  Invoice: "factures (brouillons)",
  InvoiceLine: "lignes de factures (brouillons)",
  RecurringExpense: "dépenses récurrentes",
  EvenementAgenda: "événements d'agenda",
  ContentPost: "publications",
  FichePiece: "fiches de pièce",
  PlancheMateriaux: "planches de matériaux",
  AttributionSousTraitant: "attributions de sous-traitants",
  SignalementChantier: "signalements de chantier",
  ShoppingItem: "articles de liste d'achat",
  ProjectEquipmentNeed: "besoins d'équipement",
  ProjectStart: "plan de démarrage",
  DemandeService: "demandes de service",
  Configurateur: "configurateurs 3D",
  PlanMaison: "plans 2D/3D",
  RegistreSst: "entrées du registre SST",
  Appointment: "rendez-vous",
  TaskProductivityObservation: "observations de productivité",
  EnvoiVideo: "envois de vidéo",
  ConfigurateurSignature: "signatures de configurateur",
  RecuScan: "reçus numérisés",
  FeuilleEquipe: "feuilles d'équipe",
  ConditionDebut: "conditions du début des travaux",
  BilletTransport: "billets de transport",
};

/** Alerte à mettre en évidence (lien public de suivi déjà donné au client, sûr ou possible). */
export function alerteCritique(a: string): boolean {
  return /^LIEN DE SUIVI ENVOYÉ|^Lien de suivi POSSIBLEMENT envoyé/.test(a);
}

export interface ApercuLisible {
  revenu: string;
  coutPrevu: string;
  /** Précision affichée sous le coût prévu (estimé = somme des deux projets). */
  coutPrevuNote: string | null;
  periode: string;
  deplaces: { libelle: string; n: number }[];
  totalDeplaces: number;
  todosRetires: { titre: string; raison: string }[];
  envoisAnnules: { libelle: string; prevu: string | null }[];
  /** Alertes du lien de suivi : en tête, en rouge. */
  alertesCritiques: string[];
  alertes: string[];
}

export function presenterApercu(r: ApercuFusionOk): ApercuLisible {
  const deplaces = Object.entries(r.deplaces)
    .filter(([, n]) => n > 0)
    .map(([t, n]) => ({ libelle: LIBELLES_TABLES[t] ?? t, n }))
    .sort((x, y) => y.n - x.n || x.libelle.localeCompare(y.libelle, "fr"));
  const debut = r.dateDebut ? formatJour(r.dateDebut) : null;
  const fin = r.dateFin ? formatJour(r.dateFin) : null;
  const periode = debut && fin ? (debut === fin ? debut : `du ${debut} au ${fin}`) : debut ? `début le ${debut}` : fin ? `fin le ${fin}` : "aucune date";
  return {
    revenu: formatCAD(r.revenuHT),
    coutPrevu: r.coutPrevu == null ? "aucun coût prévu" : formatCAD(r.coutPrevu),
    coutPrevuNote: r.coutPrevu != null && r.coutPrevuEstime ? "estimé : somme des deux projets, recalculé après la fusion" : null,
    periode,
    deplaces,
    totalDeplaces: deplaces.reduce((s, d) => s + d.n, 0),
    todosRetires: r.todosRetires.map((t) => ({ titre: t.titre, raison: t.raison })),
    envoisAnnules: r.envoisAnnules.map((e) => ({ libelle: e.libelle, prevu: e.prevuLe ? formatDateQuebec(e.prevuLe) : null })),
    alertesCritiques: r.alertes.filter(alerteCritique),
    alertes: r.alertes.filter((a) => !alerteCritique(a)),
  };
}

export interface CandidatFusion {
  id: string;
  name: string;
  clientId: string | null;
  clientNom: string | null;
  statut?: string | null;
}

/**
 * Projets proposés pour la fusion : le projet courant exclu, ceux du MÊME client d'abord (les seuls que le moteur
 * accepte ; les autres restent choisissables, le refus du moteur s'affiche tel quel), puis par nom.
 */
export function ordonnerCandidats(projets: CandidatFusion[], courant: { id: string; clientId: string | null }) {
  return projets
    .filter((p) => p.id !== courant.id)
    .map((p) => ({ ...p, memeClient: !!courant.clientId && p.clientId === courant.clientId }))
    .sort((a, b) => Number(b.memeClient) - Number(a.memeClient) || a.name.localeCompare(b.name, "fr"));
}

/** Au-delà de ce nombre de choix, la fenêtre utilise une liste cherchable. */
export const SEUIL_LISTE_CHERCHABLE = 15;
