import type {
  ClientType,
  LeadStage,
  LeadSource,
  ProjectStatus,
  QuoteStatus,
  TodoPriority,
  TodoStatus,
  ResourceType,
  ActivityType,
  DependencyType,
  ContactLien,
} from "@prisma/client";

export const contactLienLabel: Record<ContactLien, string> = {
  PRINCIPAL: "Principal",
  CONJOINT: "Conjoint(e)",
  AUTRE: "Autre",
};

type BadgeVariant =
  | "default"
  | "secondary"
  | "destructive"
  | "outline"
  | "success"
  | "warning"
  | "muted";

export const clientTypeLabel: Record<ClientType, string> = {
  RESIDENTIEL: "Résidentiel",
  COMMERCIAL: "Commercial",
  INSTITUTIONNEL: "Institutionnel",
};

export const leadStageLabel: Record<LeadStage, string> = {
  NOUVEAU: "Nouveau",
  CONTACTE: "Contacté",
  APPEL_SANS_REPONSE: "Appelé, pas répondu",
  RDV_BOOKE: "RDV booké",
  SOUMISSION_A_FAIRE: "Soumission à faire",
  PROPOSITION_3D: "Proposition 3D + matériaux",
  SOUMISSION: "Soumission envoyée",
  CORRECTION_SOUMISSION: "Correction soumission",
  EN_ATTENTE: "En attente",
  PAS_SUR: "Pas sûr",
  PLUS_TARD: "Plus tard",
  A_RELANCER: "À relancer",
  GAGNE: "Gagné",
  EN_COURS: "En cours",
  FINI: "Fini",
  PERDU: "Perdu",
};

export const leadStageOrder: LeadStage[] = [
  "NOUVEAU",
  "CONTACTE",
  "APPEL_SANS_REPONSE",
  "RDV_BOOKE",
  "SOUMISSION_A_FAIRE",
  "PROPOSITION_3D",
  "SOUMISSION",
  "CORRECTION_SOUMISSION",
  "EN_ATTENTE",
  "PAS_SUR",
  "PLUS_TARD",
  "A_RELANCER",
  "GAGNE",
  "EN_COURS",
  "FINI",
  "PERDU",
];

export const leadStageColor: Record<LeadStage, string> = {
  NOUVEAU: "border-t-slate-400",
  CONTACTE: "border-t-blue-500",
  APPEL_SANS_REPONSE: "border-t-sky-400",
  RDV_BOOKE: "border-t-violet-500",
  SOUMISSION_A_FAIRE: "border-t-fuchsia-500",
  PROPOSITION_3D: "border-t-purple-500",
  SOUMISSION: "border-t-amber-500",
  CORRECTION_SOUMISSION: "border-t-red-400",
  EN_ATTENTE: "border-t-yellow-400",
  PAS_SUR: "border-t-orange-400",
  PLUS_TARD: "border-t-stone-400",
  A_RELANCER: "border-t-fuchsia-500",
  GAGNE: "border-t-emerald-500",
  EN_COURS: "border-t-cyan-500",
  FINI: "border-t-teal-500",
  PERDU: "border-t-rose-500",
};

export const leadSourceLabel: Record<LeadSource, string> = {
  REFERENCE: "Référence",
  WEB: "Site web",
  EMAIL: "Courriel",
  TELEPHONE: "Téléphone",
  RESEAU_SOCIAL: "Réseau social",
  PUBLICITE: "Publicité",
  SOUMISSION_RENOVATION: "SoumissionRénovation",
  VISUALISEUR_IA: "Visualiseur IA (site)",
  PORTE_A_PORTE: "Porte-à-porte",
  AUTRE: "Autre",
};

export const projectStatusLabel: Record<ProjectStatus, string> = {
  PLANIFIE: "Planifié",
  EN_COURS: "En cours",
  EN_PAUSE: "En pause",
  TERMINE: "Terminé",
  ANNULE: "Annulé",
};

export const projectStatusVariant: Record<ProjectStatus, BadgeVariant> = {
  PLANIFIE: "secondary",
  EN_COURS: "default",
  EN_PAUSE: "warning",
  TERMINE: "success",
  ANNULE: "destructive",
};

export const quoteStatusLabel: Record<QuoteStatus, string> = {
  BROUILLON: "Brouillon",
  ENVOYE: "Envoyé",
  ACCEPTE: "Accepté",
  REFUSE: "Refusé",
  EXPIRE: "Expiré",
};

export const quoteStatusVariant: Record<QuoteStatus, BadgeVariant> = {
  BROUILLON: "muted",
  ENVOYE: "default",
  ACCEPTE: "success",
  REFUSE: "destructive",
  EXPIRE: "warning",
};

export const todoPriorityLabel: Record<TodoPriority, string> = {
  BASSE: "Basse",
  NORMALE: "Normale",
  HAUTE: "Haute",
};

export const todoPriorityVariant: Record<TodoPriority, BadgeVariant> = {
  BASSE: "muted",
  NORMALE: "secondary",
  HAUTE: "destructive",
};

export const todoStatusLabel: Record<TodoStatus, string> = {
  A_FAIRE: "À faire",
  EN_COURS: "En cours",
  FAIT: "Fait",
};

export const resourceTypeLabel: Record<ResourceType, string> = {
  EQUIPE: "Équipe",
  EQUIPEMENT: "Équipement",
  EMPLOYE: "Employé",
};

export const activityTypeLabel: Record<ActivityType, string> = {
  NOTE: "Note",
  APPEL: "Appel",
  COURRIEL: "Courriel",
  REUNION: "Réunion",
  CONVERSION: "Conversion",
  AUTRE: "Autre",
};

export const dependencyTypeLabel: Record<DependencyType, string> = {
  FS: "Fin → Début",
  SS: "Début → Début",
  FF: "Fin → Fin",
  SF: "Début → Fin",
};
