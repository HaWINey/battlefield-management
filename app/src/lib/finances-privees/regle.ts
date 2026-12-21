/**
 * Finances privées (plan 20, décision de l'admin du 2026-11-22) — règle PURE, importable partout (tests, client).
 *
 * Dans l'entreprise COMPTA_CHROME_ORG_ID (Exemple), la BANQUE (comptes, transactions, rapprochement, imports) et les
 * services du poste local (portail bancaire, portail de paie, Revenu Québec) sont réservés à UN utilisateur : COMPTA_CHROME_USER_ID
 * (l'administrateur désigné). Le rôle ne suffit pas : d'autres SUPERADMIN peuvent exister. Le reste de la comptabilité
 * reste visible selon les rôles habituels.
 *
 * Les autres entreprises gardent leur module Banque normal ; les services du poste local n'existent pas pour elles.
 * Sans COMPTA_CHROME_USER_ID : personne (fermé par défaut).
 */
export interface IdentiteFinances {
  id?: string | null;
  orgId?: string | null;
  /** Session support de la plateforme : jamais acceptée, même si elle porte l'identité de l'admin. */
  support?: unknown;
  plateforme?: boolean;
}

export interface ConfigFinances {
  orgId: string;
  userId: string | null;
}

export const MESSAGE_FINANCES_PRIVEES = "Réservé à l'administrateur désigné (COMPTA_CHROME_USER_ID) : banque et services financiers de l'entreprise.";

/** Organisation dont la banque est privée (défaut : l'opératrice). */
export function configFinances(env: Record<string, string | undefined>, orgOperateur: string): ConfigFinances {
  const org = env.COMPTA_CHROME_ORG_ID?.trim() || orgOperateur;
  const user = env.COMPTA_CHROME_USER_ID?.trim() || null;
  return { orgId: org, userId: user };
}

/** L'organisation active est celle dont la banque est privée. */
export function orgFinancesPrivees(orgActive: string | null | undefined, c: ConfigFinances, orgOperateur: string): boolean {
  return (orgActive || orgOperateur) === c.orgId;
}

/** Cette identité EST le responsable des finances de l'organisation privée. */
export function estResponsable(u: IdentiteFinances | null | undefined, c: ConfigFinances, orgOperateur: string): boolean {
  if (!u?.id || !c.userId) return false;
  if (u.support || u.plateforme) return false;
  if (!orgFinancesPrivees(u.orgId, c, orgOperateur)) return false;
  return u.id === c.userId;
}

/**
 * Accès à la banque : hors de l'organisation privée, la règle habituelle (rôle + fonction) s'applique seule → true ici ;
 * dans l'organisation privée, le responsable seulement.
 */
export function peutVoirBanque(u: IdentiteFinances | null | undefined, c: ConfigFinances, orgOperateur: string): boolean {
  if (!u) return false;
  if (!orgFinancesPrivees(u.orgId, c, orgOperateur)) return true;
  return estResponsable(u, c, orgOperateur);
}
