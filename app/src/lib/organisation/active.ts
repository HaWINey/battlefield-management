/**
 * Organisation ACTIVE (étape 7 T7.9, R5) — fonctions PURES (sans base ni Next), testées par active.test.ts.
 *
 * À la connexion, l'organisation active est choisie parmi les Membership ACTIFS de l'utilisateur :
 *   1. la préférence (dernier choix, cookie) si elle est encore un Membership actif ;
 *   2. sinon l'organisation opératrice (Exemple) si l'utilisateur en est membre ;
 *   3. sinon le 1er Membership actif (ordre de création).
 * Aucun Membership actif = aucune organisation (connexion refusée, sauf compte du portail).
 * Le rôle effectif est Membership.role de l'organisation choisie (User.role = rôle historique par défaut ;
 * identiques pour Exemple : Membership.role suit User.role, T7.1).
 */

export interface AppartenanceActive {
  organizationId: string;
  role: string;
  actif: boolean;
}

/** Cookie (non sensible : relu et vérifié contre les Membership) du dernier choix d'organisation. */
export const COOKIE_ORG_PREFEREE = "bf_org";

export function choisirOrganisation<T extends AppartenanceActive>(
  appartenances: readonly T[],
  preference: string | null | undefined,
  operateurId: string,
): T | null {
  const actives = appartenances.filter((m) => m.actif);
  if (preference) {
    const p = actives.find((m) => m.organizationId === preference);
    if (p) return p;
  }
  return actives.find((m) => m.organizationId === operateurId) ?? actives[0] ?? null;
}

/**
 * Organisation demandée par la session : celle du jeton, sinon (jeton émis avant T7.9, sans orgId)
 * l'organisation opératrice — les sessions existantes continuent de marcher sans reconnexion.
 */
export function organisationDuJeton(orgIdJeton: unknown, operateurId: string): string {
  return typeof orgIdJeton === "string" && orgIdJeton ? orgIdJeton : operateurId;
}

/** Le sélecteur ne s'affiche qu'à partir de 2 organisations (Exemple seule : rien ne change). */
export function selecteurVisible(organisations: readonly unknown[] | null | undefined): boolean {
  return (organisations?.length ?? 0) >= 2;
}

/** Utilisateur connecté sans Membership actif dans l'organisation de sa session. */
export class AccesOrganisationRefuse extends Error {
  constructor(public readonly organizationId: string) {
    super("Accès refusé : vous n'êtes pas membre actif de cette entreprise.");
    this.name = "AccesOrganisationRefuse";
  }
}
