/**
 * URL publique du CRM (sans barre oblique finale) : liens dans les courriels et textos, retours OAuth, pages publiques.
 * Réglée par AUTH_URL ; défaut http://localhost:3000 pour le développement.
 */
export function urlApp(): string {
  return (process.env.AUTH_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
}

/** Courriel de contact affiché sur les pages publiques (confidentialité, conditions). */
export function courrielContact(): string {
  return (process.env.CONTACT_EMAIL || "").trim();
}
