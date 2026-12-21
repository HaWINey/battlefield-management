/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §5, T1.7) — statuts de porte de départ et semis idempotent par organisation.
 * Configurables : on désactive, on ne supprime jamais (l'historique des cognages y pointe), pas de « Autre ».
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";

/** Comportement d'un statut (StatutPorte.type) : c'est lui, pas le code, qui pilote les règles de cognage.ts. */
export type TypeStatut =
  | "TENTATIVE" // Pas là : revisite à une autre plage ; 3 essais → plus proposée 60 jours
  | "ACCROCHE" // Pas là + accroche-porte laissé (compte comme une tentative)
  | "REFUS" // Pas intéressé : bloquée 12 mois
  | "RAPPEL" // Revenir : date obligatoire
  | "LEAD" // Intéressé : fiche lead rapide, sans RDV
  | "RDV" // RDV pris : lead + RDV
  | "VENDU" // automatique : soumission signée
  | "BLOCAGE" // Ne pas cogner : sans fin
  | "AFFICHE" // Affiche « pas de sollicitation » : bloquée 12 mois
  | "NON_ADMISSIBLE" // locataire, commerce, condo sans terrain
  | "CLIENT"; // automatique : déjà client

export const TYPES_STATUT: readonly TypeStatut[] = ["TENTATIVE", "ACCROCHE", "REFUS", "RAPPEL", "LEAD", "RDV", "VENDU", "BLOCAGE", "AFFICHE", "NON_ADMISSIBLE", "CLIENT"];

/** Types où quelqu'un a répondu à la porte (taux de contact). */
export const TYPES_CONTACT: readonly TypeStatut[] = ["REFUS", "RAPPEL", "LEAD", "RDV", "VENDU", "NON_ADMISSIBLE"];

export interface StatutDepart {
  code: string;
  libelle: string;
  /** Couleur #rrggbb ; null = couleur du type de travaux du lead (Intéressé, RDV, Vendu). */
  couleur: string;
  /** Pictogramme lucide : double TOUJOURS la couleur (daltonisme). */
  icone: string;
  ordre: number;
  grosBouton: boolean;
  type: TypeStatut;
  /** Blocage de la porte après ce statut (jours ; -1 = sans fin ; null = aucun). */
  blocageJours: number | null;
  automatique: boolean;
}

/** Durée pendant laquelle une porte n'est plus proposée après 3 « Pas là » (plan §5). */
export const JOURS_REPOS_APRES_3_TENTATIVES = 60;
export const MAX_TENTATIVES = 3;

/**
 * Statuts de départ (plan §5). Couleurs choisies lisibles par un daltonien, chacune doublée d'un pictogramme.
 * « Intéressé », « RDV pris » et « Vendu » prennent la couleur du TYPE de travaux du lead sur la carte (couleur ici = repli).
 */
export const STATUTS_DEPART: readonly StatutDepart[] = [
  { code: "PAS_LA", libelle: "Pas là", couleur: "#9ca3af", icone: "door-closed", ordre: 10, grosBouton: true, type: "TENTATIVE", blocageJours: null, automatique: false },
  { code: "PAS_LA_ACCROCHE", libelle: "Pas là + accroche-porte", couleur: "#6b7280", icone: "mail", ordre: 20, grosBouton: false, type: "ACCROCHE", blocageJours: null, automatique: false },
  { code: "PAS_INTERESSE", libelle: "Pas intéressé", couleur: "#dc2626", icone: "x-circle", ordre: 30, grosBouton: true, type: "REFUS", blocageJours: 365, automatique: false },
  { code: "REVENIR", libelle: "Revenir", couleur: "#f97316", icone: "calendar-clock", ordre: 40, grosBouton: true, type: "RAPPEL", blocageJours: null, automatique: false },
  { code: "INTERESSE", libelle: "Intéressé", couleur: "#16a34a", icone: "thumbs-up", ordre: 50, grosBouton: false, type: "LEAD", blocageJours: null, automatique: false },
  { code: "RDV_PRIS", libelle: "RDV pris", couleur: "#15803d", icone: "calendar-check", ordre: 60, grosBouton: false, type: "RDV", blocageJours: null, automatique: false },
  { code: "VENDU", libelle: "Vendu", couleur: "#166534", icone: "badge-dollar-sign", ordre: 70, grosBouton: false, type: "VENDU", blocageJours: null, automatique: true },
  { code: "NE_PAS_COGNER", libelle: "Ne pas cogner", couleur: "#111827", icone: "ban", ordre: 80, grosBouton: false, type: "BLOCAGE", blocageJours: -1, automatique: false },
  { code: "AFFICHE", libelle: "Affiche « pas de sollicitation »", couleur: "#1f2937", icone: "sign", ordre: 90, grosBouton: false, type: "AFFICHE", blocageJours: 365, automatique: false },
  { code: "NON_ADMISSIBLE", libelle: "Non admissible", couleur: "#c4b5fd", icone: "circle-slash", ordre: 100, grosBouton: false, type: "NON_ADMISSIBLE", blocageJours: null, automatique: false },
  { code: "DEJA_CLIENT", libelle: "Déjà client", couleur: "#ca8a04", icone: "star", ordre: 110, grosBouton: false, type: "CLIENT", blocageJours: null, automatique: true },
];

export const CODE_STATUT = {
  pasLa: "PAS_LA",
  accroche: "PAS_LA_ACCROCHE",
  refus: "PAS_INTERESSE",
  revenir: "REVENIR",
  interesse: "INTERESSE",
  rdv: "RDV_PRIS",
  vendu: "VENDU",
  nePasCogner: "NE_PAS_COGNER",
  affiche: "AFFICHE",
  nonAdmissible: "NON_ADMISSIBLE",
  client: "DEJA_CLIENT",
} as const;

/** Les 3 gros boutons du bas de l'écran (Pas là, Pas intéressé, Revenir), dans l'ordre. */
export function grosBoutons<S extends { grosBouton: boolean; actif?: boolean; ordre: number }>(statuts: S[]): S[] {
  return statuts.filter((s) => s.grosBouton && s.actif !== false).sort((a, b) => a.ordre - b.ordre).slice(0, 3);
}

/**
 * Semis idempotent des statuts de départ : crée ceux qui manquent (par code), ne modifie JAMAIS un statut existant
 * (couleur, libellé ou désactivation choisis par l'entreprise restent).
 */
export async function assurerStatuts(orgId: string): Promise<void> {
  const db = prismaPourOrg(prisma, orgId);
  await db.statutPorte.createMany({
    data: STATUTS_DEPART.map((s) => ({ organizationId: orgId, ...s })),
    skipDuplicates: true,
  });
}

/** Statuts de l'organisation (semés au besoin), par ordre. */
export async function statutsDe(orgId: string, actifsSeulement = false) {
  const db = prismaPourOrg(prisma, orgId);
  let statuts = await db.statutPorte.findMany({ orderBy: { ordre: "asc" } });
  if (statuts.length < STATUTS_DEPART.length) {
    await assurerStatuts(orgId);
    statuts = await db.statutPorte.findMany({ orderBy: { ordre: "asc" } });
  }
  return actifsSeulement ? statuts.filter((s) => s.actif) : statuts;
}
