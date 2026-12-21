import { createHmac, timingSafeEqual } from "node:crypto";
import { urlApp } from "@/lib/config/url-app";

/**
 * Liens publics du suivi automatique des partenaires (signés HMAC, comme les
 * soumissions) : « Ça m'intéresse » et désabonnement. La signature dépend
 * d'AUTH_SECRET — l'identifiant seul ne suffit pas.
 */

export function signerPartenaire(referrerId: string): string {
  const secret = process.env.AUTH_SECRET ?? "";
  return createHmac("sha256", secret).update(`partenaire:${referrerId}`).digest("hex").slice(0, 24);
}

export function verifierPartenaire(referrerId: string, sig: string): boolean {
  if (!sig || !process.env.AUTH_SECRET) return false;
  const attendu = Buffer.from(signerPartenaire(referrerId));
  const recu = Buffer.from(sig);
  return attendu.length === recu.length && timingSafeEqual(attendu, recu);
}

function base(): string {
  return urlApp();
}

export function lienInteret(referrerId: string): string {
  return `${base()}/partenaire/${referrerId}/${signerPartenaire(referrerId)}`;
}

export function lienDesabonnement(referrerId: string): string {
  return `${lienInteret(referrerId)}/desabonner`;
}
