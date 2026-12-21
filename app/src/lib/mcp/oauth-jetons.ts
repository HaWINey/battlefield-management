/**
 * OAuth 2.1 du connecteur MCP (Claude, ChatGPT, Grok, poste local) — calculs PURS, sans base.
 *
 * Tout est SANS ÉTAT : identifiant client, code d'autorisation, jeton d'accès et jeton de
 * renouvellement sont des charges JSON signées HMAC-SHA256 (clé dérivée d'AUTH_SECRET).
 * Révocation : la « génération » (AppSetting mcp_oauth_generation) est inscrite dans chaque
 * jeton ; l'augmenter invalide d'un coup tous les accès donnés. Le rôle de l'utilisateur est
 * revérifié en base à CHAQUE appel (lib/mcp/oauth.ts), un compte désactivé perd l'accès aussitôt.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type TypeJeton = "client" | "code" | "acces" | "renouvellement";

const PREFIXE: Record<TypeJeton, string> = { client: "bmc", code: "bma", acces: "bmx", renouvellement: "bmr" };

export const DUREE_CODE_S = 5 * 60;
export const DUREE_ACCES_S = 60 * 60;
export const DUREE_RENOUVELLEMENT_S = 90 * 24 * 60 * 60;

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

function cle(secret: string, type: TypeJeton): Buffer {
  return createHmac("sha256", secret).update(`mcp-oauth:${type}`).digest();
}

/** Signe une charge : <préfixe>.<charge base64url>.<signature base64url>. */
export function signer(secret: string, type: TypeJeton, charge: Record<string, unknown>): string {
  const corps = b64(JSON.stringify(charge));
  const sig = b64(createHmac("sha256", cle(secret, type)).update(`${PREFIXE[type]}.${corps}`).digest());
  return `${PREFIXE[type]}.${corps}.${sig}`;
}

/** Vérifie signature, type et expiration (`exp`, secondes). Retourne la charge ou null. */
export function verifier<T extends Record<string, unknown>>(secret: string, type: TypeJeton, jeton: string, maintenantS: number): T | null {
  if (typeof jeton !== "string" || jeton.length > 4096) return null;
  const parts = jeton.split(".");
  if (parts.length !== 3 || parts[0] !== PREFIXE[type]) return null;
  const attendu = createHmac("sha256", cle(secret, type)).update(`${parts[0]}.${parts[1]}`).digest();
  let recu: Buffer;
  try {
    recu = Buffer.from(parts[2], "base64url");
  } catch {
    return null;
  }
  if (recu.length !== attendu.length || !timingSafeEqual(recu, attendu)) return null;
  let charge: T;
  try {
    charge = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
  if (!charge || typeof charge !== "object") return null;
  const exp = (charge as { exp?: unknown }).exp;
  if (typeof exp === "number" && exp < maintenantS) return null;
  return charge;
}

/** PKCE S256 : base64url(sha256(verifier)) === challenge. */
export function pkceValide(verifierPkce: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifierPkce ?? "")) return false;
  const calc = b64(createHash("sha256").update(verifierPkce).digest());
  const a = Buffer.from(calc);
  const b = Buffer.from(challenge ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Hôtes des assistants IA dont l'adresse de retour (redirect_uri) est acceptée, en https SEULEMENT et par nom d'hôte
 * EXACT (pas de sous-domaine, pas de port d'un autre site, pas de « chatgpt.com.autre.tld »). Ajouter un hôte = permettre
 * à cette application de DEMANDER l'accès ; l'accès reste donné par un administrateur (ADMIN / SUPERADMIN) connecté au
 * CRM, sur la page de consentement, pour son organisation seulement, avec PKCE S256.
 */
export const HOTES_REDIRECTION_PERMIS: readonly string[] = [
  // Claude (claude.ai, Claude Cowork, Claude Desktop en ligne) : https://claude.ai/api/mcp/auth_callback
  "claude.ai",
  // Claude, nouvelle adresse : https://claude.com/api/mcp/auth_callback
  "claude.com",
  // ChatGPT (connecteurs / applications) : https://chatgpt.com/connector_platform_oauth_redirect
  // et https://chatgpt.com/connector/oauth/{id}
  "chatgpt.com",
  // Grok (xAI), application grand public : adresse exacte de retour non vérifiée, hôte seulement
  "grok.com",
  // Grok (xAI), console des développeurs : adresse exacte de retour non vérifiée, hôte seulement
  "console.x.ai",
];

/**
 * Adresses de retour acceptées à l'inscription d'un client : celles des assistants IA de HOTES_REDIRECTION_PERMIS
 * (https, hôte exact) et le poste local en http (Claude Desktop / Claude Code, outils de développement).
 * Aucune autre application ne peut donc obtenir un accès, même si quelqu'un vous envoie un lien.
 */
export function redirectionPermise(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.username || u.password || u.hash) return false;
  if (u.protocol === "https:" && !u.port && HOTES_REDIRECTION_PERMIS.includes(u.hostname)) return true;
  if (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname)) return true;
  return false;
}

/** Nom affiché d'un client (nettoyé, court). */
export function nomClient(n: unknown): string {
  const s = typeof n === "string" ? n.replace(/[\u0000-\u001f<>]/g, "").trim() : "";
  return (s || "Claude").slice(0, 80);
}

/**
 * Chemin de retour sûr après connexion : chemin RELATIF du site seulement (pas « //hôte »,
 * pas « /\\hôte », pas d'URL absolue d'un autre site). Sinon : /dashboard.
 */
export function cheminRetourSur(v: unknown, origine: string): string {
  if (typeof v !== "string" || !v) return "/dashboard";
  let chemin = v;
  if (/^https?:\/\//i.test(v)) {
    try {
      const u = new URL(v);
      if (u.origin !== new URL(origine).origin) return "/dashboard";
      chemin = u.pathname + u.search;
    } catch {
      return "/dashboard";
    }
  }
  if (!chemin.startsWith("/") || chemin.startsWith("//") || chemin.includes("\\")) return "/dashboard";
  if (chemin.startsWith("/login")) return "/dashboard";
  return chemin;
}
