/**
 * Console de la plateforme (module 13 §2-3, T13.2, T13.6) — règles d'accès PURES (sans base ni Next), testées par acces.test.ts.
 *
 *  - R4 : console `/admin` = rôle de PLATEFORME SUPER_ADMIN (User.platformRole, jamais le rôle d'une entreprise),
 *         2FA active, session de 8 h au plus depuis la connexion (à défaut d'un sous-domaine séparé).
 *  - R5 : mode Conformité = SUPER_ADMIN seulement (pas SUPPORT), code 2FA redemandé à l'ouverture, 30 min.
 *  - R16 : session support = SUPER_ADMIN, motif obligatoire, 60 min au plus, lecture seule par défaut.
 */

export type RolePlateforme = "SUPER_ADMIN" | "SUPPORT";

/** Session de la console : 8 h depuis la connexion (R4). */
export const DUREE_CONSOLE_MS = 8 * 3600_000;
/** Mode Conformité : 30 min (R5). */
export const DUREE_CONFORMITE_MS = 30 * 60_000;
/** Session support : 60 min au plus (R16). */
export const DUREE_SUPPORT_MAX_MIN = 60;
/** Motif : au moins quelques mots. */
export const MOTIF_MIN = 5;
export const MOTIF_MAX = 500;

export type DecisionConsole = "ok" | "refuse" | "2fa" | "reconnexion";

export interface EtatAcces {
  platformRole: RolePlateforme | null | undefined;
  /** 2FA active (UserTwoFactor.actifDepuis non nul). */
  deuxFacteurs: boolean;
  /** Heure de la connexion (ms), posée dans le jeton à la connexion ; absente = jeton d'avant la console. */
  connecteLe: number | null | undefined;
  /** Session support en cours (l'identité est celle de la cible) : jamais la console. */
  enSupport?: boolean;
}

/** Décision d'accès à la console. « refuse » = rien n'est révélé (renvoi au tableau de bord). */
export function decisionConsole(e: EtatAcces, maintenant = Date.now()): DecisionConsole {
  if (e.enSupport) return "refuse";
  if (e.platformRole !== "SUPER_ADMIN") return "refuse";
  if (!e.deuxFacteurs) return "2fa";
  if (typeof e.connecteLe !== "number" || !Number.isFinite(e.connecteLe)) return "reconnexion";
  if (maintenant - e.connecteLe > DUREE_CONSOLE_MS || e.connecteLe > maintenant + 60_000) return "reconnexion";
  return "ok";
}

/** Mode Conformité (R5) : SUPER_ADMIN seulement — SUPPORT et les utilisateurs des entreprises jamais. */
export function peutOuvrirConformite(platformRole: RolePlateforme | null | undefined): boolean {
  return platformRole === "SUPER_ADMIN";
}

/** Motif nettoyé, ou null s'il est trop court. */
export function motifValide(m: unknown): string | null {
  if (typeof m !== "string") return null;
  const t = m.replace(/\s+/g, " ").trim();
  if (t.length < MOTIF_MIN) return null;
  return t.slice(0, MOTIF_MAX);
}

/** Durée d'une session support (minutes) bornée à [5, 60] ; défaut 30. */
export function dureeSupport(min: unknown): number {
  const n = typeof min === "number" ? min : Number(min);
  if (!Number.isFinite(n)) return 30;
  return Math.min(DUREE_SUPPORT_MAX_MIN, Math.max(5, Math.round(n)));
}

/** Une session (Conformité ou support) est-elle encore valide ? */
export function sessionValide(s: { finLe: Date | null; expireLe: Date } | null | undefined, maintenant = new Date()): boolean {
  return !!s && !s.finLe && s.expireLe.getTime() > maintenant.getTime();
}
