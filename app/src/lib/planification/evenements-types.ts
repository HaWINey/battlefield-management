/** Types et constantes du calendrier de Planification — module neutre (serveur ET client). */

export type CalendarEventKind = "task" | "appointment" | "leadRdv" | "clientRdv" | "partnerCall" | "subCall" | "agendaEvent";

/** « Agenda » auquel appartient l'événement (cases de la barre latérale, couleurs). */
export type CanalCalendrier = "chantier" | "visite" | "appel" | "partenaire" | "sousTraitant" | "trajet" | "equipe";

/** Plan 27 : détail d'un événement d'agenda d'équipe (sérialisé pour le navigateur ; déjà filtré par la visibilité). */
export interface DetailAgenda {
  evenementId: string;
  occupe: boolean;
  type: string;
  journeeEntiere: boolean;
  notes: string | null;
  visibilite: string | null;
  bloqueDispos: boolean;
  recFreq: string | null;
  recJours: number[];
  /** « AAAA-MM-JJ » (dernier jour inclus). */
  recFin: string | null;
  serieDebut: string | null;
  serieFin: string | null;
  createurNom: string | null;
  participantIds: string[];
  leadId: string | null;
  clientId: string | null;
  projectId: string | null;
  modifiable: boolean;
}

export interface EvenementCalendrier {
  id: string;
  title: string;
  sousTitre?: string;
  start: string;
  end: string;
  /** Couleur propre (tâche de chantier) ; vide = couleur du canal. */
  color: string;
  href: string;
  allDay?: boolean;
  /** Objet CRM derrière l'événement (glisser-déposer, assignation). Absent = bloc calculé. */
  kind?: CalendarEventKind;
  rawId?: string;
  canal: CanalCalendrier;
  typeLibelle: string;
  adresse?: string | null;
  telephone?: string | null;
  /** Personne qui y va (null = personne précise). */
  personneId: string | null;
  assigneDirect: boolean;
  /** Visite : minutes de route prévues avant ; bloc trajet : sa durée. */
  trajetMin?: number;
  /** Minutes qui manquent pour s'y rendre à temps (0 / absent = ça passe). */
  manqueMin?: number;
  /** Bloc trajet : visite qui suit. */
  parentId?: string;
  /** Plan 27 : événement d'agenda d'équipe (kind « agendaEvent »). */
  agenda?: DetailAgenda;
}

export const CANAUX: { id: CanalCalendrier; label: string; couleur: string }[] = [
  { id: "visite", label: "Visites et RDV", couleur: "#f59e0b" },
  { id: "appel", label: "Appels clients", couleur: "#0ea5e9" },
  { id: "chantier", label: "Chantiers", couleur: "#10b981" },
  { id: "partenaire", label: "Appels partenaires", couleur: "#d04c6c" },
  { id: "sousTraitant", label: "Appels sous-traitants", couleur: "#7c3aed" },
  { id: "equipe", label: "Équipe (indispos, réunions…)", couleur: "#64748b" },
  { id: "trajet", label: "Déplacements", couleur: "#64748b" },
];

export interface MembreEquipe {
  id: string;
  nom: string;
  couleur: string;
}

export function initiales(nom: string): string {
  const mots = nom.replace(/\([^)]*\)/g, " ").replace(/[^\p{L}\s-]/gu, " ").trim().split(/[\s-]+/).filter(Boolean);
  return ((mots[0]?.[0] ?? "") + (mots.length > 1 ? mots[mots.length - 1][0] : mots[0]?.[1] ?? "")).toUpperCase();
}
