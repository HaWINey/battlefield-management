import { secretsEgaux } from "@/lib/securite/secret";
import { createHmac } from "node:crypto";
import { urlApp } from "@/lib/config/url-app";

/**
 * Liens publics signés (HMAC) — permettent au client de télécharger sa
 * soumission sans compte. La signature dépend d'AUTH_SECRET : impossible à
 * forger, et l'id seul ne suffit pas.
 */

export function signQuoteToken(quoteId: string): string {
  const secret = process.env.AUTH_SECRET ?? "";
  return createHmac("sha256", secret).update(`quote:${quoteId}`).digest("hex").slice(0, 24);
}

export function verifyQuoteToken(quoteId: string, sig: string): boolean {
  return !!sig && secretsEgaux(signQuoteToken(quoteId), sig);
}

/** PDF brut (téléchargement direct). */
export function publicQuoteUrl(quoteId: string): string {
  const base = urlApp();
  return `${base}/api/public/soumission/${quoteId}/${signQuoteToken(quoteId)}`;
}

/** Page de consultation + signature en ligne. */
export function publicSignUrl(quoteId: string): string {
  const base = urlApp();
  return `${base}/soumission/${quoteId}/${signQuoteToken(quoteId)}`;
}

/**
 * L4-13 : même page, ouverte par l'équipe « comme le client » : `?apercu=equipe` fait que la page n'envoie pas
 * l'ouverture au compteur (utile sur un téléphone sans session CRM, ou pour Claude via un navigateur).
 */
export function publicSignUrlApercuEquipe(quoteId: string): string {
  return `${publicSignUrl(quoteId)}?apercu=equipe`;
}

/**
 * Page de SUIVI d'un projet pour le client (/suivi/<projet>/<sig>, lecture seule). Clé DÉRIVÉE d'AUTH_SECRET et
 * propre aux suivis : un jeton de soumission (ou de facture) ne vaut jamais pour un suivi, même avec le même id.
 * Sans AUTH_SECRET : aucun jeton n'est valide (refus plutôt qu'une signature devinable).
 */
function cleSuivi(): Buffer | null {
  const secret = process.env.AUTH_SECRET;
  if (!secret) return null;
  return createHmac("sha256", secret).update("cle-derivee:suivi-projet:v1").digest();
}

export function signProjectToken(projectId: string): string {
  const cle = cleSuivi();
  if (!cle) return "";
  return createHmac("sha256", cle).update(`suivi:${projectId}`).digest("hex").slice(0, 24);
}

export function verifyProjectToken(projectId: string, sig: string): boolean {
  if (!projectId || !sig || typeof sig !== "string") return false;
  const attendu = signProjectToken(projectId);
  return !!attendu && secretsEgaux(attendu, sig);
}

/** Lien de suivi du projet à donner au client (courriel de confirmation, envoi du lien, fiche du projet). */
export function publicSuiviUrl(projectId: string): string {
  const base = urlApp();
  return `${base}/suivi/${projectId}/${signProjectToken(projectId)}`;
}

export function signInvoiceToken(invoiceId: string): string {
  const secret = process.env.AUTH_SECRET ?? "";
  return createHmac("sha256", secret).update(`invoice:${invoiceId}`).digest("hex").slice(0, 24);
}

export function verifyInvoiceToken(invoiceId: string, sig: string): boolean {
  return !!sig && secretsEgaux(signInvoiceToken(invoiceId), sig);
}

/** PDF public d'une facture client (téléchargement direct, lien signé). */
export function publicInvoiceUrl(invoiceId: string): string {
  const base = urlApp();
  return `${base}/api/public/facture/${invoiceId}/${signInvoiceToken(invoiceId)}`;
}
