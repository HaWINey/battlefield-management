/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.3) — lien de la carte d'affaires QR /v/<slug> et paramètre ?p= signé d'un
 * accroche-porte (« Pas là + accroche-porte » : le lead né du QR est rattaché à la porte). Fonctions pures (secret en
 * argument), comme les liens HMAC de lib/partenaires/liens.ts. Serveur seulement (node:crypto).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { urlApp } from "@/lib/config/url-app";

/** Paramètre ?p= d'un accroche-porte : « <porteId>.<signature> » (HMAC-SHA256 tronqué, secret = AUTH_SECRET). */
export function signerPorte(porteId: string, secret: string): string {
  return createHmac("sha256", secret).update(`pap-porte:${porteId}`).digest("hex").slice(0, 24);
}

export function parametrePorte(porteId: string, secret: string): string {
  return `${porteId}.${signerPorte(porteId, secret)}`;
}

/** Identifiant de porte d'un paramètre ?p= signé ; null si absent, mal formé ou signature fausse (comparaison à temps constant). */
export function lirePorteSignee(p: string | null | undefined, secret: string | null | undefined): string | null {
  if (!p || !secret || p.length > 120) return null;
  const i = p.lastIndexOf(".");
  if (i <= 0) return null;
  const id = p.slice(0, i);
  const sig = p.slice(i + 1);
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id) || !/^[0-9a-f]{24}$/.test(sig)) return null;
  const attendu = Buffer.from(signerPorte(id, secret));
  const recu = Buffer.from(sig);
  return attendu.length === recu.length && timingSafeEqual(attendu, recu) ? id : null;
}

/** URL publique de la carte d'un vendeur (avec la porte signée si fournie). */
export function lienCarte(base: string, slug: string, porteId: string | null, secret: string | null | undefined): string {
  const url = `${base.replace(/\/$/, "")}/v/${encodeURIComponent(slug)}`;
  return porteId && secret ? `${url}?p=${encodeURIComponent(parametrePorte(porteId, secret))}` : url;
}

/** Base des liens publics (AUTH_URL, comme les autres liens signés). */
export function basePublique(): string {
  return urlApp();
}
