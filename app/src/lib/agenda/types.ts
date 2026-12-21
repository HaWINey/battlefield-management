/**
 * Plan 27 — agenda d'équipe : types d'événements, visibilité, récurrence. Module NEUTRE (serveur ET client).
 */

export const TYPES_EVENEMENT_AGENDA = [
  { id: "INDISPONIBLE", label: "Indisponible", couleur: "#64748b", bloque: true },
  { id: "CONGE", label: "Congé / vacances", couleur: "#94a3b8", bloque: true },
  { id: "REUNION", label: "Réunion interne", couleur: "#475569", bloque: true },
  { id: "FORMATION", label: "Formation", couleur: "#8b5cf6", bloque: true },
  { id: "PERSONNEL", label: "Rendez-vous personnel", couleur: "#78716c", bloque: true },
  { id: "BUREAU", label: "Travail de bureau", couleur: "#c2a26b", bloque: false },
  { id: "ACHAT", label: "Achat / livraison", couleur: "#0d9488", bloque: true },
  { id: "RAPPEL", label: "Rappel / note", couleur: "#eab308", bloque: false },
  { id: "AUTRE", label: "Autre", couleur: "#6366f1", bloque: false },
] as const;

export type TypeEvenementAgenda = (typeof TYPES_EVENEMENT_AGENDA)[number]["id"];
export const IDS_TYPES_AGENDA = TYPES_EVENEMENT_AGENDA.map((t) => t.id) as TypeEvenementAgenda[];

export function typeAgenda(id: string | null | undefined) {
  return TYPES_EVENEMENT_AGENDA.find((t) => t.id === id) ?? TYPES_EVENEMENT_AGENDA[TYPES_EVENEMENT_AGENDA.length - 1];
}

export const VISIBILITES_AGENDA = [
  { id: "EQUIPE", label: "Toute l'équipe voit les détails" },
  { id: "PRIVE", label: "Privé : les autres voient « Occupé »" },
  { id: "BUREAU", label: "Bureau seulement (invisible aux comptes terrain)" },
] as const;
export type VisibiliteAgenda = (typeof VISIBILITES_AGENDA)[number]["id"];

export const FREQUENCES_AGENDA = [
  { id: "", label: "Ne se répète pas" },
  { id: "JOUR", label: "Chaque jour" },
  { id: "SEMAINE", label: "Chaque semaine" },
  { id: "MOIS", label: "Chaque mois" },
] as const;
export type FrequenceAgenda = "JOUR" | "SEMAINE" | "MOIS";

/** Données d'un événement (formulaire, action serveur, MCP). Dates en ISO ; heures de Québec côté interface. */
export interface DonneesEvenementAgenda {
  titre?: string;
  type: string;
  debut: string;
  fin: string;
  journeeEntiere?: boolean;
  notes?: string | null;
  adresse?: string | null;
  visibilite?: string;
  bloqueDispos?: boolean;
  /** Vide = toute l'équipe. */
  participantIds?: string[];
  recFreq?: string | null;
  recJours?: number[];
  /** « AAAA-MM-JJ », dernier jour inclus. */
  recFin?: string | null;
  leadId?: string | null;
  clientId?: string | null;
  projectId?: string | null;
}

/** Identifiant d'une occurrence dans le calendrier : « <id de l'événement>|<début ISO de l'occurrence> ». */
export function idOccurrence(evenementId: string, debut: Date | string): string {
  return `${evenementId}|${typeof debut === "string" ? debut : debut.toISOString()}`;
}
export function lireIdOccurrence(raw: string): { evenementId: string; occurrence: Date | null } {
  const [evenementId, iso] = raw.split("|");
  const d = iso ? new Date(iso) : null;
  return { evenementId, occurrence: d && !Number.isNaN(d.getTime()) ? d : null };
}

/**
 * Plages d'une personne (créneaux clients, grisé du calendrier). Si elle a son propre horaire (AvailabilityRule.userId),
 * il REMPLACE celui de l'entreprise ; sinon (ou personne précise) : les plages de l'entreprise (userId null).
 */
export function reglesDePersonne<R extends { userId?: string | null }>(rules: R[], personneId: string | null): R[] {
  if (personneId) {
    const propres = rules.filter((r) => r.userId === personneId);
    if (propres.length) return propres;
  }
  return rules.filter((r) => !r.userId);
}
