/**
 * Connexion OAuth Gmail par organisation : l'organisation qui a lancé la connexion est inscrite dans le `state`
 * (protégé par le cookie de lib/securite/oauth-etat.ts) ; au retour, elle doit être l'organisation active de la
 * session (sinon : changement d'organisation entre l'aller et le retour → refus, rien n'est enregistré).
 */
export function etatAvecOrganisation(orgId: string, aleatoire: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(orgId)) throw new Error("Identifiant d'organisation invalide.");
  return `${orgId}.${aleatoire}`;
}

/** Organisation inscrite dans le `state` (null si le format est inattendu). */
export function organisationDeLEtat(etat: string | null): string | null {
  if (!etat) return null;
  const i = etat.lastIndexOf(".");
  if (i <= 0) return null;
  const org = etat.slice(0, i);
  return /^[A-Za-z0-9_-]+$/.test(org) ? org : null;
}

/** Adresses comparées sans casse ni espaces. */
export const memeAdresse = (a?: string | null, b?: string | null): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
