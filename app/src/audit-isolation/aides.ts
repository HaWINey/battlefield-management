/**
 * Audit « 2e organisation » — AIDES du banc d'essai (src/audit-isolation/LISEZMOI.md) : garde de la base jetable,
 * filet anti-envoi (fetch), session simulée (enTantQue), action serveur, route d'API, client MCP par jeton OAuth,
 * sortants capturés.
 *
 * Exige, en tête du fichier de test, les vi.mock de src/audit-isolation/mocks.ts (session, next/headers, next/cache,
 * envois). Sans le mock de « @/auth », enTantQue n'a aucun effet sur auth() / currentUser().
 */
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll } from "vitest";
import { NextRequest } from "next/server";
import { getURLFromRedirectError, isRedirectError } from "next/dist/client/components/redirect";
import { isNotFoundError } from "next/dist/client/components/not-found";
import { horsOrganisation, prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { membreActif, viderCacheAppartenance } from "@/lib/organisation/session";
import { AccesOrganisationRefuse } from "@/lib/organisation/active";
import { exigerOrganisationDisponible } from "@/lib/organisation/statut";
import { dansRequete, lireSortants, noterSortant, viderSortants as vider, type SessionSimulee, type Sortant } from "./mocks";

export type { Sortant } from "./mocks";

/** Ce qu'il faut d'un utilisateur pour agir en son nom (UtilisateurBanc convient). */
export interface Acteur {
  id: string;
}

// ── Garde : base JETABLE seulement ──────────────────────────────────────────────

/** Forme de DATABASE_URL posée par scripts/tests-integration.sh (conteneur crm-test-pg-<pid>, base « test »). */
const URL_JETABLE = /@crm-test-pg-\d+:5432\/test(\?|$)/;

/**
 * Refuse de continuer hors de la base jetable de scripts/tests-integration.sh : APP_ENV=test, DATABASE_URL (et
 * DATABASE_URL_APP en RLS_APP=1) vers le conteneur temporaire crm-test-pg-<pid>, base « test ». Jamais la prod ni le staging.
 */
export function verifierBaseJetable(): void {
  const url = process.env.DATABASE_URL ?? "";
  const app = process.env.DATABASE_URL_APP;
  if (process.env.APP_ENV !== "test") throw new Error("Banc d'isolation : APP_ENV doit valoir « test » (scripts/tests-integration.sh).");
  if (!URL_JETABLE.test(url)) throw new Error("Banc d'isolation : DATABASE_URL n'est pas la base jetable de scripts/tests-integration.sh — refus.");
  if (app !== undefined && !URL_JETABLE.test(app)) throw new Error("Banc d'isolation : DATABASE_URL_APP n'est pas la base jetable — refus.");
}

/** true = l'application tourne en crm_app (RLS exercé) : la suite a été lancée avec RLS_APP=1. */
export const modeRls = (): boolean => !!process.env.DATABASE_URL_APP;

// ── Filet anti-envoi : fetch ────────────────────────────────────────────────────

let fetchOrigine: typeof fetch | null = null;
let reponseIa = "{}";

/** Contenu rendu par la fausse OpenRouter (message de l'assistant) tant que le filet est posé. */
export function definirReponseIa(contenu: string): void {
  reponseIa = contenu;
}

/**
 * Remplace globalThis.fetch : tout appel vers un tiers est NOTÉ (sortant « http ») et reçoit une réponse factice
 * (OpenRouter : une complétion `reponseIa` au coût 0 ; autres : `{}`), sauf le MinIO jetable (S3_TEST_ENDPOINT).
 * Rien ne sort du conteneur de test.
 */
export function installerFiletFetch(): void {
  if (fetchOrigine) return;
  const vrai = globalThis.fetch;
  fetchOrigine = vrai;
  const permis = new Set<string>();
  // Variable du banc de test seulement (MinIO jetable) : lue par nom, elle n'est pas une variable de l'application.
  const minio = process.env["S3_TEST_" + "ENDPOINT"];
  if (minio) permis.add(new URL(minio).host);
  globalThis.fetch = (async (entree: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
    const url = new URL(href, "http://local.invalid");
    // data: = décodage local, rien ne sort (ex. le moteur de mise en page de @react-pdf, yoga-layout, charge son wasm
    // embarqué par fetch("data:application/octet-stream;base64,…") : intercepté, il recevait « {} » et le PDF plantait).
    if (url.protocol === "data:") return vrai(entree, init);
    if (permis.has(url.host)) return vrai(entree, init);
    const methode = (init?.method ?? (entree instanceof Request ? entree.method : "GET")).toUpperCase();
    noterSortant({ etape: "http", canal: url.hostname, destinataire: url.href, texte: typeof init?.body === "string" ? init.body.slice(0, 4000) : "", categorie: methode });
    const corps = /openrouter\.ai$/.test(url.hostname)
      ? { id: "banc", choices: [{ message: { role: "assistant", content: reponseIa }, finish_reason: "stop" }], usage: { prompt_tokens: 0, completion_tokens: 0, cost: 0 } }
      : {};
    return new Response(JSON.stringify(corps), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

export function retirerFiletFetch(): void {
  if (fetchOrigine) globalThis.fetch = fetchOrigine;
  fetchOrigine = null;
}

/**
 * beforeAll / afterAll COMMUNS (à appeler une fois, au premier niveau du fichier de test, AVANT preparerBanc) :
 * garde de la base jetable puis filet fetch ; le filet est retiré à la fin du fichier.
 */
export function gardeCommune(): void {
  beforeAll(() => {
    verifierBaseJetable();
    installerFiletFetch();
  });
  afterAll(() => retirerFiletFetch());
}

// ── Sortants ────────────────────────────────────────────────────────────────────

/** Courriels / textos / appels HTTP SIMULÉS depuis le dernier viderSortants() (organisation de l'envoi résolue). */
export function sortants(): Promise<Sortant[]> {
  return lireSortants();
}

export function viderSortants(): void {
  vider();
}

// ── Session simulée ─────────────────────────────────────────────────────────────

export interface OptionsSession {
  /**
   * Ne pas reproduire la vérification d'appartenance de lib/organisation/session.ts (Membership actif + entreprise
   * disponible) : simule un jeton dont l'orgId a été forgé, pour voir ce que le code fait SANS cette barrière.
   */
  sansVerifier?: boolean;
  /** En-têtes de la requête simulée (headers() de next/headers). */
  entetes?: HeadersInit;
}

/**
 * Exécute fn comme UNE requête de `utilisateur` connecté dans `orgId` (défaut : l'opératrice) :
 *  - session simulée (mock de @/auth) avec l'orgId et le rôle du Membership dans cette organisation (rôle global du compte
 *    s'il n'en a pas), comme le jeton émis par src/auth.ts ;
 *  - même contrôle que lib/organisation/session.ts : Membership ACTIF (sinon AccesOrganisationRefuse) et entreprise ni
 *    suspendue ni fermée (OrganisationIndisponible) — sauf `sansVerifier` ;
 *  - fn tourne dans avecOrganisation(orgId) : getOrgId() = orgId.
 * Compte SOUS_TRAITANT : auth() rend null (verrou n° 2), authBrut() la session ; AUCUNE organisation imposée (comme une
 * vraie requête du portail : getOrgId() retombe alors sur l'opératrice).
 * utilisateur null : aucune session (webhook, page publique) ; orgId donné = organisation imposée, sinon aucune.
 */
export async function enTantQue<T>(utilisateur: Acteur | null, orgId: string | null, fn: () => Promise<T>, o: OptionsSession = {}): Promise<T> {
  if (!utilisateur) return dansRequete(null, () => (orgId ? avecOrganisation(orgId, fn) : fn()), o.entetes);
  const org = orgId ?? ORG_OPERATEUR_ID;
  const u = await horsOrganisation(() => prisma.user.findUniqueOrThrow({ where: { id: utilisateur.id }, select: { id: true, name: true, email: true, role: true } }));
  const m = await horsOrganisation(() => prisma.membership.findUnique({ where: { userId_organizationId: { userId: u.id, organizationId: org } }, select: { role: true } }));
  viderCacheAppartenance(u.id);
  const session: SessionSimulee = { id: u.id, name: u.name, email: u.email, role: m?.role ?? u.role, orgId: org };
  if (u.role === "SOUS_TRAITANT") return dansRequete(session, fn, o.entetes);
  if (!o.sansVerifier) {
    if (!(await horsOrganisation(() => membreActif(u.id, org)))) throw new AccesOrganisationRefuse(org);
    await exigerOrganisationDisponible(org);
  }
  return dansRequete(session, () => avecOrganisation(org, fn), o.entetes);
}

// ── Action serveur ──────────────────────────────────────────────────────────────

/** Issue d'un appel : valeur rendue (souvent `{ ok, error }` pour une action()), ou exception classée. */
export type ResultatAppel<T> =
  | { ok: true; valeur: T }
  | { ok: false; erreur: unknown; message: string; /** redirect() de Next : URL visée. */ redirection: string | null; /** notFound() de Next. */ introuvable: boolean };

function echec(e: unknown): { ok: false; erreur: unknown; message: string; redirection: string | null; introuvable: boolean } {
  const redirection = isRedirectError(e) ? getURLFromRedirectError(e) : null;
  return { ok: false, erreur: e, message: (e as Error)?.message ?? String(e), redirection, introuvable: isNotFoundError(e) };
}

/**
 * Appelle une action serveur EXPORTÉE (ex. `import { updateProject } from "@/app/(app)/projets/actions"`) en tant que
 * `utilisateur` dans `orgId`, avec ses arguments. Ne lève jamais : refus de session, redirect() et notFound() sont classés.
 */
export async function appelerAction<A extends unknown[], R>(utilisateur: Acteur | null, orgId: string | null, fn: (...a: A) => Promise<R>, ...args: A): Promise<ResultatAppel<R>> {
  try {
    return { ok: true, valeur: await enTantQue(utilisateur, orgId, () => fn(...args)) };
  } catch (e) {
    return echec(e);
  }
}

// ── Route d'API (ou route.ts de toute page) ─────────────────────────────────────

interface RouteConnue {
  fichier: string;
  segments: string[];
}

let routes: RouteConnue[] | null = null;

/** Toutes les route.ts de src/app (groupes « (x) » et créneaux « @x » retirés du chemin). */
function routesConnues(): RouteConnue[] {
  if (routes) return routes;
  const racine = path.join(process.cwd(), "src/app");
  const liste: RouteConnue[] = [];
  const parcourir = (dossier: string, segments: string[]) => {
    for (const nom of readdirSync(dossier)) {
      const plein = path.join(dossier, nom);
      if (statSync(plein).isDirectory()) {
        const ignore = /^\(.*\)$/.test(nom) || nom.startsWith("@");
        parcourir(plein, ignore ? segments : [...segments, nom]);
      } else if (nom === "route.ts" || nom === "route.tsx") liste.push({ fichier: plein, segments });
    }
  };
  parcourir(racine, []);
  routes = liste;
  return liste;
}

/** Correspondance chemin → route : rang (statiques d'abord) et paramètres, ou null. */
function correspondre(r: RouteConnue, parts: string[]): { rang: number; params: Record<string, string | string[]> } | null {
  const params: Record<string, string | string[]> = {};
  let rang = 0;
  for (let i = 0; i < r.segments.length; i++) {
    const s = r.segments[i];
    const optionnel = /^\[\[\.\.\.(.+)\]\]$/.exec(s);
    const reste = /^\[\.\.\.(.+)\]$/.exec(s);
    if (optionnel || reste) {
      const valeurs = parts.slice(i);
      if (reste && valeurs.length === 0) return null;
      params[(optionnel ?? reste)![1]] = valeurs;
      return { rang: rang + 2, params };
    }
    if (i >= parts.length) return null;
    const dyn = /^\[(.+)\]$/.exec(s);
    if (dyn) {
      params[dyn[1]] = parts[i];
      rang += 1;
    } else if (s !== parts[i]) return null;
  }
  return r.segments.length === parts.length ? { rang, params } : null;
}

export interface OptionsRoute {
  /** Session : utilisateur connecté (enTantQue). Absent / null = requête SANS session (webhook, lien public). */
  utilisateur?: Acteur | null;
  /** Organisation de la session (défaut : opératrice). Sans utilisateur : organisation IMPOSÉE (avecOrganisation), sinon aucune. */
  org?: string | null;
  /** Corps : chaîne, FormData, octets, ou objet (envoyé en JSON). */
  corps?: unknown;
  entetes?: Record<string, string>;
  /** Module de la route, si la recherche automatique ne la trouve pas : `await import("@/app/api/…/route")`. */
  module?: Record<string, unknown>;
  /** Paramètres de route imposés (sinon tirés du chemin). */
  params?: Record<string, string | string[]>;
  sansVerifier?: boolean;
}

export interface ReponseRoute {
  status: number;
  entetes: Headers;
  texte: string;
  /** Corps JSON, ou undefined s'il n'en est pas. */
  json: unknown;
  octets: Buffer;
  /** Le handler a levé (redirect(), notFound(), refus de session…) au lieu de répondre : status 0. */
  erreur?: { message: string; redirection: string | null; introuvable: boolean; erreur: unknown };
}

const BASE_URL = () => process.env.AUTH_URL ?? "https://crm.example.com";

/**
 * Appelle le handler `method` de la route qui sert `chemin` (ex. "/api/leads/abc?x=1") avec une vraie NextRequest et
 * `{ params }`, comme Next. Le fichier route.ts est trouvé sous src/app (statiques avant dynamiques) ou donné par `module`.
 */
export async function appelerRoute(method: string, chemin: string, o: OptionsRoute = {}): Promise<ReponseRoute> {
  const url = new URL(chemin, BASE_URL());
  let mod = o.module;
  let params = o.params ?? {};
  if (!mod) {
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const candidats = routesConnues()
      .map((r) => ({ r, m: correspondre(r, parts) }))
      .filter((x): x is { r: RouteConnue; m: NonNullable<ReturnType<typeof correspondre>> } => x.m !== null)
      .sort((a, b) => a.m.rang - b.m.rang);
    if (!candidats.length) throw new Error(`Aucune route.ts ne sert ${url.pathname} (passer { module }).`);
    mod = (await import(/* @vite-ignore */ candidats[0].r.fichier)) as Record<string, unknown>;
    params = o.params ?? candidats[0].m.params;
  }
  const handler = mod[method.toUpperCase()] as ((req: NextRequest, ctx: { params: Record<string, string | string[]> }) => Promise<Response> | Response) | undefined;
  if (typeof handler !== "function") throw new Error(`La route de ${url.pathname} n'exporte pas ${method.toUpperCase()}.`);
  const entetes = new Headers(o.entetes);
  let body: BodyInit | undefined;
  if (o.corps !== undefined && o.corps !== null) {
    if (typeof o.corps === "string" || o.corps instanceof FormData || o.corps instanceof URLSearchParams || o.corps instanceof Uint8Array) body = o.corps as BodyInit;
    else {
      body = JSON.stringify(o.corps);
      if (!entetes.has("content-type")) entetes.set("content-type", "application/json");
    }
  }
  const req = new NextRequest(url, { method: method.toUpperCase(), headers: entetes, body });
  const executer = async () => handler(req, { params });
  let rep: Response;
  try {
    rep = o.utilisateur
      ? await enTantQue(o.utilisateur, o.org ?? null, executer, { sansVerifier: o.sansVerifier, entetes })
      : await enTantQue(null, o.org ?? null, executer, { entetes });
  } catch (e) {
    const x = echec(e);
    return { status: 0, entetes: new Headers(), texte: "", json: undefined, octets: Buffer.alloc(0), erreur: { message: x.message, redirection: x.redirection, introuvable: x.introuvable, erreur: e } };
  }
  const octets = Buffer.from(await rep.arrayBuffer());
  const texte = octets.toString("utf8");
  let json: unknown;
  try {
    json = JSON.parse(texte);
  } catch {
    json = undefined;
  }
  return { status: rep.status, entetes: rep.headers, texte, json, octets };
}

// ── Client MCP (jeton OAuth lié à l'utilisateur + la compagnie) ─────────────────

const REDIRECT_MCP = "https://claude.ai/api/mcp/auth_callback";
const VERIF_PKCE = "verificateur-pkce-du-banc-d-isolation-assez-long-pour-etre-valide-0123456789";
let clientOauth: string | null = null;

/**
 * Jeton d'accès OAuth RÉEL (lib/mcp/oauth.ts : client inscrit, code PKCE, échange), comme Claude l'obtient : lié à
 * l'utilisateur ET à l'organisation. null = refusé (pas de Membership ADMIN/SUPERADMIN actif dans cette organisation).
 */
export async function jetonMcp(utilisateur: Acteur, orgId: string): Promise<string | null> {
  const { createHash } = await import("node:crypto");
  const { echangerJeton, emettreCode, inscrireClient, validerDemande } = await import("@/lib/mcp/oauth");
  if (!clientOauth) {
    const c = inscrireClient({ redirect_uris: [REDIRECT_MCP], client_name: "Banc d'isolation" });
    if (!c.ok) throw new Error(c.description);
    clientOauth = c.client.client_id as string;
  }
  const defi = createHash("sha256").update(VERIF_PKCE).digest("base64url");
  const v = validerDemande({ client_id: clientOauth, redirect_uri: REDIRECT_MCP, response_type: "code", code_challenge: defi, code_challenge_method: "S256" });
  if (!v.ok) throw new Error(v.message);
  const code = await emettreCode(v.d, utilisateur.id, orgId);
  const r = await echangerJeton({ grant_type: "authorization_code", client_id: clientOauth, code, redirect_uri: REDIRECT_MCP, code_verifier: VERIF_PKCE });
  return r.ok ? (r.corps.access_token as string) : null;
}

export interface ReponseMcp {
  /** Statut HTTP de /api/mcp (401 sans jeton valide, 403 fonction mcp non incluse / entreprise suspendue). */
  status: number;
  /** Réponse JSON-RPC brute. */
  corps: unknown;
  resultat?: { tools?: { name: string; description?: string }[]; content?: { type?: string; text?: string }[]; isError?: boolean; instructions?: string; [k: string]: unknown };
  erreur?: { code: number; message: string };
}

export interface ClientMcp {
  /** Jeton obtenu (null = refusé : les appels partent alors SANS jeton et rendent 401). */
  jeton: string | null;
  rpc(method: string, params?: Record<string, unknown>): Promise<ReponseMcp>;
  /** tools/list : noms des outils visibles (vide si refus). */
  lister(): Promise<ReponseMcp & { noms: string[] }>;
  /** tools/call : `texte` = textes du contenu concaténés. */
  appeler(outil: string, args?: Record<string, unknown>): Promise<ReponseMcp & { texte: string }>;
}

/**
 * Client MCP de `utilisateur` dans `orgId` : jeton OAuth réel puis POST sur la VRAIE route /api/mcp (authentification,
 * fonction « mcp » du forfait, entreprise disponible, serveur), sans session de navigateur.
 */
export async function clientMcp(utilisateur: Acteur, orgId: string): Promise<ClientMcp> {
  const jeton = await jetonMcp(utilisateur, orgId);
  const routeMcp = (await import("@/app/api/mcp/route")) as unknown as Record<string, unknown>;
  let n = 0;
  const rpc = async (method: string, params?: Record<string, unknown>): Promise<ReponseMcp> => {
    const r = await appelerRoute("POST", "/api/mcp", {
      module: routeMcp,
      corps: { jsonrpc: "2.0", id: ++n, method, ...(params ? { params } : {}) },
      entetes: jeton ? { authorization: `Bearer ${jeton}` } : {},
    });
    if (r.erreur) throw r.erreur.erreur;
    const c = r.json as { result?: ReponseMcp["resultat"]; error?: ReponseMcp["erreur"] } | undefined;
    return { status: r.status, corps: r.json ?? r.texte, resultat: c?.result, erreur: c?.error };
  };
  return {
    jeton,
    rpc,
    async lister() {
      const r = await rpc("tools/list");
      return { ...r, noms: (r.resultat?.tools ?? []).map((t) => t.name) };
    },
    async appeler(outil, args = {}) {
      const r = await rpc("tools/call", { name: outil, arguments: args });
      return { ...r, texte: (r.resultat?.content ?? []).map((c) => c.text ?? "").join("\n") };
    },
  };
}
