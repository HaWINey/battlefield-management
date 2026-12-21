/**
 * Registre de santé-sécurité (étape d, 2026-12-11) : règles PURES, sans base de données (testées par regles.test.ts).
 * Appliquées côté serveur par lib/sst/registre.ts, lib/sst/enquete.ts et le pont MCP (modules/sst.ts).
 *
 * - Données de santé : le travailleur voit SES entrées (travailleurUserId ou creeParId = lui), les responsables
 *   (SUPERADMIN / ADMIN / OFFICE) voient tout, personne d'autre.
 * - Jamais de suppression. Après signature, l'entrée ne se modifie plus : correction = note datée (RegistreSstNote).
 * - Notifications : texte FIXE, sans aucun détail (ni nom, ni blessure, ni lieu).
 */
import type { Role } from "@prisma/client";

export const TYPES_SST = ["ACCIDENT", "INCIDENT", "MALAISE"] as const;
export type TypeSst = (typeof TYPES_SST)[number];
export const LIBELLE_TYPE_SST: Record<TypeSst, string> = {
  ACCIDENT: "Accident (blessure)",
  INCIDENT: "Incident (sans blessure, passé proche)",
  MALAISE: "Malaise",
};

export const SUITES_SST = ["RETOUR_TRAVAIL", "CLINIQUE_HOPITAL", "DOMICILE"] as const;
export type SuiteSst = (typeof SUITES_SST)[number];
export const LIBELLE_SUITE_SST: Record<SuiteSst, string> = {
  RETOUR_TRAVAIL: "Retour au travail",
  CLINIQUE_HOPITAL: "Clinique ou hôpital",
  DOMICILE: "Retour à la maison",
};

/** Cas d'accident grave à déclarer sur-le-champ à la CNESST. */
export const CAS_GRAVES = ["DECES", "MEMBRE", "TRAUMATISME", "PLUSIEURS_BLESSES", "DOMMAGES"] as const;
export type CasGrave = (typeof CAS_GRAVES)[number];
export const LIBELLE_CAS_GRAVE: Record<CasGrave, string> = {
  DECES: "Décès d'un travailleur",
  MEMBRE: "Perte totale ou partielle d'un membre ou de son usage",
  TRAUMATISME: "Traumatisme physique important",
  PLUSIEURS_BLESSES: "Plusieurs travailleurs blessés qui ne pourront pas travailler pendant un jour ouvrable",
  DOMMAGES: "Dommages matériels importants",
};

export const TELEPHONE_CNESST = "1 844 838-0808";
export const TEL_CNESST = "+18448380808";
export const MESSAGE_ECRAN_GRAVE =
  "Appelle le bureau et la CNESST maintenant : 1 844 838-0808. Rapport écrit dans les 24 heures. Ne touche pas aux lieux avant l'arrivée de l'inspecteur, sauf pour éviter une aggravation.";

/** Ne garde que les cas graves connus (sans doublon, dans l'ordre de la liste). */
export function casGravesValides(cas: readonly unknown[] | null | undefined): CasGrave[] {
  const s = new Set((cas ?? []).filter((c): c is string => typeof c === "string"));
  return CAS_GRAVES.filter((c) => s.has(c));
}

/** Vrai dès qu'un des cinq cas d'accident grave est coché. */
export function estAccidentGrave(casGraves: readonly unknown[] | null | undefined): boolean {
  return casGravesValides(casGraves).length > 0;
}

/** Libellé de la case « dommages » : le seuil vient des réglages de l'organisation, jamais du code. */
export function libelleDommages(seuil: number | null | undefined): string {
  if (seuil == null || !Number.isFinite(seuil) || seuil <= 0) return `${LIBELLE_CAS_GRAVE.DOMMAGES} (seuil à faire saisir par l'administrateur)`;
  const montant = new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }).format(seuil);
  return `${LIBELLE_CAS_GRAVE.DOMMAGES} (${montant} ou plus)`;
}

// ── Accès ────────────────────────────────────────────────────────────────────

export interface UtilisateurSst {
  id: string;
  role: Role;
}
export interface EntreeAcces {
  travailleurUserId?: string | null;
  creeParId?: string | null;
}

export const estResponsableSst = (role: Role): boolean => role === "SUPERADMIN" || role === "ADMIN" || role === "OFFICE";
/** Détails de santé (blessure, description, premiers secours) dans les résumés MCP et les exports par Claude. */
export const voitDetailsSanteMcp = (role: Role): boolean => role === "SUPERADMIN" || role === "ADMIN";

/** Le travailleur voit SES entrées, les responsables tout, personne d'autre. */
export function peutLire(user: UtilisateurSst, entree: EntreeAcces): boolean {
  if (estResponsableSst(user.role)) return true;
  if (user.role === "SOUS_TRAITANT" || user.role === "VENDEUR_PAP") return false;
  return (!!entree.travailleurUserId && entree.travailleurUserId === user.id) || (!!entree.creeParId && entree.creeParId === user.id);
}

/** Une entrée signée ne se modifie plus (correction = note datée). */
export function peutModifier(entree: { signedAt?: Date | string | null }): boolean {
  return !entree.signedAt;
}

// ── Notifications ────────────────────────────────────────────────────────────

/**
 * Texte FIXE envoyé aux responsables : aucun détail de l'événement (ni nom, ni blessure, ni lieu), seulement un lien.
 * `grave` : même chose, marqué urgent, pour les administrateurs.
 */
export function messageNotificationSst(lien: string, opts: { grave?: boolean } = {}): string {
  const base = "Un événement de santé-sécurité a été inscrit, ouvre Battlefield";
  return opts.grave ? `URGENT : ${base} et appelle le chantier. ${lien}` : `${base} : ${lien}`;
}

// ── Suivi CNESST ─────────────────────────────────────────────────────────────

/** { cle: date ISO } depuis le Json de RegistreSst.suivi (valeurs invalides ignorées). */
export function lireSuivi(suivi: unknown): Record<string, string> {
  if (!suivi || typeof suivi !== "object" || Array.isArray(suivi)) return {};
  const o: Record<string, string> = {};
  for (const [k, v] of Object.entries(suivi as Record<string, unknown>)) if (typeof v === "string" && v) o[k] = v;
  return o;
}

// ── Correctifs d'enquête ─────────────────────────────────────────────────────

export interface Correctif {
  id: string;
  description: string;
  responsableId: string | null;
  /** AAAA-MM-JJ */
  echeance: string | null;
  /** AAAA-MM-JJ */
  faitLe: string | null;
  todoId: string | null;
}

export function lireCorrectifs(brut: unknown): Correctif[] {
  if (!Array.isArray(brut)) return [];
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return brut
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
    .map((c) => ({
      id: s(c.id) ?? "",
      description: s(c.description) ?? "",
      responsableId: s(c.responsableId),
      echeance: s(c.echeance),
      faitLe: s(c.faitLe),
      todoId: s(c.todoId),
    }))
    .filter((c) => c.id && c.description);
}

/** Correctif en retard : échéance passée (jour de Québec `aujourdhui`, AAAA-MM-JJ) et pas fait. */
export const correctifEnRetard = (c: Pick<Correctif, "echeance" | "faitLe">, aujourdhui: string): boolean =>
  !c.faitLe && !!c.echeance && c.echeance < aujourdhui;

export const sourceRefCorrectif = (enqueteId: string, correctifId: string) => `sst-correctif:${enqueteId}:${correctifId}`;
