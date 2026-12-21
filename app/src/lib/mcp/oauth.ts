/**
 * OAuth 2.1 du connecteur MCP — partie serveur (base, environnement). Calculs purs : oauth-jetons.ts.
 *
 * Flux (spécification MCP « Authorization ») :
 *  1. L'assistant (Claude, ChatGPT, Grok…) appelle /api/mcp sans jeton → 401 + WWW-Authenticate (resource_metadata).
 *  2. Il lit /.well-known/oauth-protected-resource puis /.well-known/oauth-authorization-server.
 *  3. Il s'inscrit (POST /api/oauth/register) → client_id signé (adresses de retour de HOTES_REDIRECTION_PERMIS seulement).
 *  4. Il ouvre /oauth/authorize : connexion au CRM + consentement, réservé SUPERADMIN / ADMIN.
 *  5. Il échange le code (POST /api/oauth/token, PKCE S256) → jeton d'accès 1 h + renouvellement 90 j.
 *     La réponse d'autorisation porte `iss` (RFC 9207, annoncé par authorization_response_iss_parameter_supported).
 * Accès révocable d'un coup : `revoquerAccesMcp()` (augmente la génération, TOUT le serveur). Révocation CIBLÉE (audit
 * 2e organisation, lot 9) : `revoquerMcpCompagnie(orgId)` (Organization.mcpRevoqueLe) et `revoquerMcpMembre(orgId, userId)`
 * (Membership.mcpRevoqueLe) — un jeton (code, accès, renouvellement) émis AVANT la date est refusé ; les autres
 * compagnies et les autres utilisateurs ne sont pas touchés.
 */

import { reglagesPlateforme } from "@/lib/reglages";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import {
  DUREE_ACCES_S,
  DUREE_CODE_S,
  DUREE_RENOUVELLEMENT_S,
  nomClient,
  pkceValide,
  redirectionPermise,
  signer,
  verifier,
} from "@/lib/mcp/oauth-jetons";
import { urlApp } from "@/lib/config/url-app";

const CLE_GENERATION = "mcp_oauth_generation";
/** Date de la dernière révocation globale : coupe aussi les clés de l'API publique créées avant (F1). */
const CLE_REVOCATION_GLOBALE = "mcp_oauth_revoque_le";
export const ROLES_OAUTH = ["SUPERADMIN", "ADMIN"] as const;
export const PORTEE = "crm";

export function baseUrl(): string {
  return urlApp();
}
export const urlRessource = () => `${baseUrl()}/api/mcp`;
export const urlMetadonneesRessource = () => `${baseUrl()}/.well-known/oauth-protected-resource`;

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET manquant");
  return s;
}
const maintenant = () => Math.floor(Date.now() / 1000);

let generationCache: { v: number; a: number } | null = null;
export async function generation(): Promise<number> {
  if (generationCache && Date.now() - generationCache.a < 30_000) return generationCache.v;
  // Réglage de la PLATEFORME (lib/reglages.ts) : la génération révoque les jetons de tout le serveur MCP.
  const r = await reglagesPlateforme().lire(CLE_GENERATION);
  const v = Number(r ?? "1") || 1;
  generationCache = { v, a: Date.now() };
  return v;
}

/**
 * Coupe TOUS les accès donnés aux assistants IA par OAuth (connecteurs à reconnecter) ET toutes les clés de l'API
 * publique créées avant maintenant (audit API v1, F1 : même portée, tout le serveur ; une clé créée après marche).
 * La date est écrite AVANT la génération : une erreur entre les deux laisse les clés coupées, jamais l'inverse.
 */
export async function revoquerAccesMcp(): Promise<number> {
  await reglagesPlateforme().ecrire(CLE_REVOCATION_GLOBALE, new Date().toISOString());
  revocationCache = null;
  const v = (await generation()) + 1;
  await reglagesPlateforme().ecrire(CLE_GENERATION, String(v));
  generationCache = null;
  return v;
}

let revocationCache: { v: number | null; a: number } | null = null;
/** Date (ms) de la dernière révocation globale (revoquerAccesMcp), null si jamais. Lue par lib/api-publique/auth.ts. */
export async function revocationGlobaleLe(): Promise<number | null> {
  if (revocationCache && Date.now() - revocationCache.a < 30_000) return revocationCache.v;
  const r = await reglagesPlateforme().lire(CLE_REVOCATION_GLOBALE);
  const t = r ? Date.parse(r) : NaN;
  const v = Number.isFinite(t) ? t : null;
  revocationCache = { v, a: Date.now() };
  return v;
}

/**
 * Coupe tous les accès du connecteur d'UNE compagnie (jetons émis avant maintenant) ; effet immédiat (lu à chaque appel).
 * Les membres se reconnectent ensuite depuis Claude (nouveau consentement = nouveaux jetons).
 */
export async function revoquerMcpCompagnie(orgId: string): Promise<Date> {
  const le = new Date();
  await prisma.organization.update({ where: { id: orgId }, data: { mcpRevoqueLe: le } });
  return le;
}

/** Coupe les accès du connecteur d'UN utilisateur dans UNE compagnie (ses jetons émis avant maintenant). */
export async function revoquerMcpMembre(orgId: string, userId: string): Promise<Date> {
  const le = new Date();
  await prisma.membership.update({ where: { userId_organizationId: { userId, organizationId: orgId } }, data: { mcpRevoqueLe: le } });
  return le;
}

/**
 * Moment d'émission d'un jeton, en ms : `ie` (jetons émis depuis la révocation ciblée), sinon déduit de l'expiration
 * (`exp` − durée, jetons d'avant). Inconnu : 0 (= émis avant toute révocation).
 */
function emisLeMs(c: { ie?: unknown; exp?: unknown }, dureeS: number): number {
  if (typeof c.ie === "number" && Number.isFinite(c.ie)) return c.ie;
  return typeof c.exp === "number" && Number.isFinite(c.exp) ? (c.exp - dureeS) * 1000 : 0;
}

// ── Clients (inscription dynamique, RFC 7591) ───────────────────────────────

export interface ChargeClient extends Record<string, unknown> {
  r: string[];
  n: string;
  iat: number;
}

export function inscrireClient(body: Record<string, unknown>): { ok: true; client: Record<string, unknown> } | { ok: false; erreur: string; description: string } {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (uris.length === 0 || uris.length > 5) return { ok: false, erreur: "invalid_redirect_uri", description: "redirect_uris requis (1 à 5)" };
  const refusees = uris.filter((u) => !redirectionPermise(u));
  if (refusees.length) return { ok: false, erreur: "invalid_redirect_uri", description: `Adresse de retour non permise : ${refusees[0].slice(0, 120)}` };
  const n = nomClient(body.client_name);
  const iat = maintenant();
  const client_id = signer(secret(), "client", { r: uris, n, iat });
  return {
    ok: true,
    client: {
      client_id,
      client_id_issued_at: iat,
      client_name: n,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: PORTEE,
    },
  };
}

export function lireClient(clientId: string): ChargeClient | null {
  const c = verifier<ChargeClient>(secret(), "client", clientId, maintenant());
  return c && Array.isArray(c.r) ? c : null;
}

// ── Demande d'autorisation ──────────────────────────────────────────────────

export interface DemandeAutorisation {
  clientId: string;
  nomClient: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

/** Valide les paramètres de /oauth/authorize. `redirige` = l'erreur peut être renvoyée au client. */
export function validerDemande(p: Record<string, string | undefined>): { ok: true; d: DemandeAutorisation } | { ok: false; message: string } {
  const client = p.client_id ? lireClient(p.client_id) : null;
  if (!client) return { ok: false, message: "Application inconnue : relancez la connexion depuis votre assistant (Claude, ChatGPT, Grok…)." };
  const redirectUri = p.redirect_uri ?? (client.r.length === 1 ? client.r[0] : "");
  if (!client.r.includes(redirectUri)) return { ok: false, message: "Adresse de retour non reconnue pour cette application." };
  if (p.response_type !== "code") return { ok: false, message: "Type de réponse non pris en charge (code seulement)." };
  if (!p.code_challenge || (p.code_challenge_method ?? "plain") !== "S256") return { ok: false, message: "PKCE S256 requis." };
  if (p.resource && p.resource.replace(/\/$/, "") !== urlRessource()) return { ok: false, message: "Ressource inconnue." };
  return { ok: true, d: { clientId: p.client_id!, nomClient: client.n, redirectUri, state: p.state ?? "", codeChallenge: p.code_challenge } };
}

/** Code d'autorisation de `userId` pour l'organisation `orgId` (organisation active au consentement : le connecteur n'opère QUE là). */
export async function emettreCode(d: DemandeAutorisation, userId: string, orgId: string): Promise<string> {
  return signer(secret(), "code", {
    c: d.clientId.slice(-32),
    r: d.redirectUri,
    u: userId,
    o: orgId,
    ch: d.codeChallenge,
    g: await generation(),
    j: randomBytes(12).toString("base64url"),
    ie: Date.now(),
    exp: maintenant() + DUREE_CODE_S,
  });
}

/** Adresse de retour vers l'application, avec `iss` (RFC 9207 : le client vérifie que la réponse vient bien de nous). */
export function urlRetour(redirectUri: string, params: Record<string, string>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries({ ...params, iss: baseUrl() })) if (v) u.searchParams.set(k, v);
  return u.toString();
}

// ── Jetons ──────────────────────────────────────────────────────────────────

/** Codes déjà échangés (usage unique ; une seule instance du CRM). */
const codesUtilises = new Map<string, number>();
function marquerCode(j: string): boolean {
  const t = maintenant();
  for (const [k, exp] of codesUtilises) if (exp < t) codesUtilises.delete(k);
  if (codesUtilises.has(j)) return false;
  codesUtilises.set(j, t + DUREE_CODE_S + 60);
  return true;
}

/**
 * Étape 7 R11 : chaque jeton porte UNE organisation (`o`, choisie au consentement = organisation active du compte) ;
 * le serveur MCP n'opère que dans celle-là. Le rôle qui compte est celui du Membership ACTIF dans cette organisation,
 * jamais User.role seul. Jetons d'avant (sans `o`) : organisation opératrice, comme avant.
 */
export async function utilisateurAutorise(userId: string, orgId: string = ORG_OPERATEUR_ID, emisLe?: number) {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true, name: true, email: true, role: true, active: true,
      memberships: { where: { organizationId: orgId, actif: true }, select: { role: true, mcpRevoqueLe: true, organization: { select: { mcpRevoqueLe: true } } } },
    },
  });
  const m = u?.memberships[0];
  if (!u || !u.active || !m || !(ROLES_OAUTH as readonly string[]).includes(m.role)) return null;
  const role = m.role;
  // Révocation ciblée : jeton émis avant la révocation du membre ou de la compagnie = refusé (lu en base à chaque appel).
  if (emisLe !== undefined && [m.mcpRevoqueLe, m.organization.mcpRevoqueLe].some((d) => d && emisLe <= d.getTime())) return null;
  return { id: u.id, name: u.name, email: u.email, role, active: u.active, orgId };
}

const orgDuJeton = (o: unknown): string => (typeof o === "string" && o ? o : ORG_OPERATEUR_ID);

type ReponseJeton = { ok: true; corps: Record<string, unknown> } | { ok: false; erreur: string; description: string };

async function jetonsPour(userId: string, clientId: string, orgId: string): Promise<Record<string, unknown>> {
  const g = await generation();
  const t = maintenant();
  const ie = Date.now();
  return {
    access_token: signer(secret(), "acces", { u: userId, o: orgId, g, aud: urlRessource(), ie, exp: t + DUREE_ACCES_S }),
    token_type: "Bearer",
    expires_in: DUREE_ACCES_S,
    refresh_token: signer(secret(), "renouvellement", { u: userId, o: orgId, c: clientId.slice(-32), g, j: randomBytes(9).toString("base64url"), ie, exp: t + DUREE_RENOUVELLEMENT_S }),
    scope: PORTEE,
  };
}

export async function echangerJeton(f: Record<string, string>): Promise<ReponseJeton> {
  const refus = (description: string, erreur = "invalid_grant"): ReponseJeton => ({ ok: false, erreur, description });
  const client = f.client_id ? lireClient(f.client_id) : null;
  if (!client) return refus("client_id invalide", "invalid_client");
  const g = await generation();

  if (f.grant_type === "authorization_code") {
    const code = verifier<{ c: string; r: string; u: string; o?: string; ch: string; g: number; j: string; ie?: number; exp?: number }>(secret(), "code", f.code ?? "", maintenant());
    if (!code) return refus("code invalide ou expiré");
    if (code.c !== f.client_id.slice(-32)) return refus("code émis pour une autre application");
    if (f.redirect_uri && f.redirect_uri !== code.r) return refus("redirect_uri différente");
    if (code.g !== g) return refus("accès révoqué");
    if (!pkceValide(f.code_verifier ?? "", code.ch)) return refus("code_verifier invalide");
    if (!marquerCode(code.j)) return refus("code déjà utilisé");
    const orgId = orgDuJeton(code.o);
    if (!(await utilisateurAutorise(code.u, orgId, emisLeMs(code, DUREE_CODE_S)))) return refus("compte non autorisé ou accès révoqué");
    return { ok: true, corps: await jetonsPour(code.u, f.client_id, orgId) };
  }

  if (f.grant_type === "refresh_token") {
    const r = verifier<{ u: string; o?: string; c: string; g: number; ie?: number; exp?: number }>(secret(), "renouvellement", f.refresh_token ?? "", maintenant());
    if (!r || r.c !== f.client_id.slice(-32)) return refus("jeton de renouvellement invalide");
    if (r.g !== g) return refus("accès révoqué");
    const orgId = orgDuJeton(r.o);
    if (!(await utilisateurAutorise(r.u, orgId, emisLeMs(r, DUREE_RENOUVELLEMENT_S)))) return refus("compte non autorisé ou accès révoqué");
    return { ok: true, corps: await jetonsPour(r.u, f.client_id, orgId) };
  }

  return refus("grant_type non pris en charge", "unsupported_grant_type");
}

/** Jeton d'accès (« Bearer ») → utilisateur autorisé, sinon null. */
export async function utilisateurDuJeton(jeton: string) {
  if (!jeton.startsWith("bmx.")) return null;
  const a = verifier<{ u: string; o?: string; g: number; aud: string; ie?: number; exp?: number }>(secret(), "acces", jeton, maintenant());
  if (!a || a.aud !== urlRessource() || a.g !== (await generation())) return null;
  return utilisateurAutorise(a.u, orgDuJeton(a.o), emisLeMs(a, DUREE_ACCES_S));
}

export function metadonneesServeur() {
  const b = baseUrl();
  return {
    issuer: b,
    authorization_endpoint: `${b}/oauth/authorize`,
    token_endpoint: `${b}/api/oauth/token`,
    registration_endpoint: `${b}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    // RFC 9207 : chaque réponse d'autorisation (code ou erreur) porte `iss` = issuer (voir urlRetour).
    authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [PORTEE],
    service_documentation: `${b}/conditions`,
  };
}

export function metadonneesRessource() {
  return {
    resource: urlRessource(),
    authorization_servers: [baseUrl()],
    scopes_supported: [PORTEE],
    bearer_methods_supported: ["header"],
    resource_name: "Battlefield Management",
  };
}
