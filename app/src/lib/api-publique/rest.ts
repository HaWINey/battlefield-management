/**
 * API publique REST /api/v1 — couche HTTP MINCE au-dessus du serveur MCP (lib/mcp/serveur.ts → handle).
 *
 * Rien n'est réimplémenté : liste et appel d'outils passent par `handle` comme un appel du connecteur OAuth du même
 * administrateur (décision de l'admin, 2026-12-19 : « l'API a les mêmes actions ») — mêmes outils (MCP, pont générique
 * actions_crm / executer_action_crm / executer_lot_crm, outils dédiés du pont, outils de l'opératrice selon les mêmes
 * règles), mêmes contrôles de rôle (acteur = créateur de la clé), même isolation par organisation (avecOrganisation +
 * prismaOrg), même journal, même approbation (envoi / argent / suppression → ActionEnAttente, RIEN n'est exécuté).
 * L'ensemble vient de `estAppelPublic` (lib/mcp/serveur.ts), source unique avec /api/mcp. Deux différences seulement :
 * l'exception « envois directs de l'admin » ne s'applique JAMAIS à une clé (toujours l'approbation), et les ressources UI
 * (MCP Apps) ne sont pas servies (pas de route). Le terminal du serveur n'y est jamais (aucun outil n'y mène, test bloquant).
 *
 * Limites : 120 appels / minute / clé (en-têtes X-RateLimit-* sur chaque réponse authentifiée, 429 + Retry-After) ;
 * 20 clés refusées / 10 min / IP (CF-Connecting-IP) → 429 avant même de lire la clé.
 */
import { NextResponse } from "next/server";
import { journal } from "@/lib/journal";
import { compteFenetre, fenetreFixe, ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { refusFonction } from "@/lib/acces/garde";
import { organisationDisponible } from "@/lib/organisation/statut";
import { CODE_FONCTION_NON_INCLUSE, contenuDe, estAppelPublic, handle, type Acces, type RpcMsg } from "@/lib/mcp/serveur";
import { authentifierCle, type CleAuthentifiee } from "./auth";
import { cleDeLEntete } from "./cles";

import { FENETRE_CLE_MS, FENETRE_ECHECS_MS, LIMITE_ECHECS_IP, LIMITE_PAR_CLE, TAILLE_MAX_CORPS, VERSION_API } from "./limites";

export { FENETRE_CLE_MS, FENETRE_ECHECS_MS, LIMITE_ECHECS_IP, LIMITE_PAR_CLE, TAILLE_MAX_CORPS, VERSION_API };
const NOM_OUTIL = /^[a-z0-9_]{1,64}$/;

export type CodeErreur =
  | "cle_manquante"
  | "cle_invalide"
  | "trop_d_echecs"
  | "limite_depassee"
  | "fonction_non_incluse"
  | "entreprise_suspendue"
  | "outil_inconnu"
  | "json_invalide"
  | "corps_trop_gros"
  | "echec_outil"
  | "erreur_interne";

type Entetes = Record<string, string>;
const BASE: Entetes = { "Cache-Control": "no-store" };

export function erreur(status: number, code: CodeErreur, message: string, entetes: Entetes = {}, extra: Record<string, unknown> = {}): Response {
  return NextResponse.json({ erreur: { code, message }, ...extra }, { status, headers: { ...BASE, ...entetes } });
}
const ok = (status: number, corps: unknown, entetes: Entetes) => NextResponse.json(corps, { status, headers: { ...BASE, ...entetes } });

const secondesAvant = (d: Date, maintenant: number) => String(Math.max(1, Math.ceil((d.getTime() - maintenant) / 1000)));

/** Index public (aucune donnée) : version, liens, limites. */
export function indexApi(base: string): Response {
  return ok(200, {
    nom: "Battlefield Management — API publique",
    version: VERSION_API,
    authentification: "Authorization: Bearer bm_… (clé créée dans Réglages → API, par un administrateur)",
    liens: { outils: `${base}/api/v1/outils`, appel: `${base}/api/v1/outils/{nom}`, mcp: `${base}/api/mcp` },
    limites: {
      appelsParMinuteParCle: LIMITE_PAR_CLE,
      clesRefuseesParIpPar10Minutes: LIMITE_ECHECS_IP,
      tailleMaxCorpsOctets: TAILLE_MAX_CORPS,
    },
    approbation:
      "Les outils qui envoient, touchent à l'argent ou suppriment n'exécutent rien : la réponse est 202 avec enAttente: true, un administrateur approuve dans le CRM (Approbations IA).",
  }, {});
}

export type RouteApi = { type: "outils" } | { type: "appel"; nom: string };

/** Authentifie, limite, contrôle l'accès de l'organisation, puis sert la route. */
export async function traiterApi(req: Request, route: RouteApi, maintenant: number = Date.now()): Promise<Response> {
  // 1. IP qui a trop échoué : refus AVANT de regarder la clé (pas de devinette en série).
  const cleEchecs = `api:echec:${ipPourLimite(req)}`;
  if ((await compteFenetre(cleEchecs, FENETRE_ECHECS_MS, maintenant)) >= LIMITE_ECHECS_IP) {
    const fin = fenetreFixe(FENETRE_ECHECS_MS, maintenant).expireAt;
    return erreur(429, "trop_d_echecs", "Trop de clés refusées depuis cette adresse : réessayer plus tard.", { "Retry-After": secondesAvant(fin, maintenant) });
  }

  // 2. Clé.
  const cle = cleDeLEntete(req.headers.get("authorization"));
  const defi = { "WWW-Authenticate": 'Bearer realm="api"' };
  if (!cle) return erreur(401, "cle_manquante", "En-tête Authorization: Bearer <clé> requis.", defi);
  let auth: CleAuthentifiee | null;
  try {
    auth = await authentifierCle(cle, new Date(maintenant));
  } catch (e) {
    journal.error("[api] vérification de la clé en échec", (e as Error).message);
    return erreur(500, "erreur_interne", "Vérification de la clé impossible pour le moment.");
  }
  if (!auth) {
    await limiteParFenetre(cleEchecs, LIMITE_ECHECS_IP, FENETRE_ECHECS_MS, maintenant);
    return erreur(401, "cle_invalide", "Clé inconnue, révoquée, expirée, ou dont le créateur n'est plus administrateur.", defi);
  }

  // 3. Limite par clé (fenêtre fixe d'une minute) : en-têtes sur chaque réponse authentifiée.
  const t = await limiteParFenetre(`api:cle:${auth.cle.id}`, LIMITE_PAR_CLE, FENETRE_CLE_MS, maintenant);
  const fin = fenetreFixe(FENETRE_CLE_MS, maintenant).expireAt;
  const limites: Entetes = {
    "X-RateLimit-Limit": String(LIMITE_PAR_CLE),
    "X-RateLimit-Remaining": String(t.ok ? Math.max(0, LIMITE_PAR_CLE - t.compte) : 0),
    "X-RateLimit-Reset": String(Math.floor(fin.getTime() / 1000)),
  };
  if (!t.ok) return erreur(429, "limite_depassee", `Limite de ${LIMITE_PAR_CLE} appels par minute atteinte.`, { ...limites, "Retry-After": secondesAvant(fin, maintenant) });

  // 4. Même porte que /api/mcp : connecteur inclus dans l'accès de l'organisation, organisation disponible.
  if (await refusFonction("mcp", req, auth.orgId)) return erreur(403, "fonction_non_incluse", "Le connecteur (MCP / API) n'est pas inclus dans l'accès de cette entreprise.", limites);
  if (!(await organisationDisponible(auth.orgId))) return erreur(403, "entreprise_suspendue", "L'accès de cette entreprise est suspendu.", limites);

  const a: Acces = { mode: "oauth", userId: auth.user.id, nom: auth.user.name ?? auth.user.email, orgId: auth.orgId, via: "api", cleNom: auth.cle.nom };
  return route.type === "outils" ? listerOutils(a, limites) : appelerOutil(req, a, route.nom, limites);
}

type ReponseRpc = {
  result?: { tools?: { name: string; description?: string; inputSchema?: unknown }[]; content?: { type?: string; text?: string; data?: string; mimeType?: string }[]; isError?: boolean };
  error?: { code: number; message: string };
} | null;

async function listerOutils(a: Acces, limites: Entetes): Promise<Response> {
  const r = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, estAppelPublic(a, true), a)) as ReponseRpc;
  if (r?.error) return erreurRpc(r.error, limites);
  const outils = (r?.result?.tools ?? []).map((t) => ({ nom: t.name, description: t.description ?? "", parametres: t.inputSchema ?? { type: "object" } }));
  return ok(200, { total: outils.length, outils }, limites);
}

async function appelerOutil(req: Request, a: Acces, nom: string, limites: Entetes): Promise<Response> {
  if (!NOM_OUTIL.test(nom)) return erreur(404, "outil_inconnu", "Outil inconnu.", limites);
  const longueur = Number(req.headers.get("content-length") ?? "0");
  if (longueur > TAILLE_MAX_CORPS) return erreur(413, "corps_trop_gros", `Corps limité à ${TAILLE_MAX_CORPS} octets.`, limites);
  let texte: string;
  try {
    texte = await req.text();
  } catch {
    return erreur(400, "json_invalide", "Corps illisible.", limites);
  }
  if (texte.length > TAILLE_MAX_CORPS) return erreur(413, "corps_trop_gros", `Corps limité à ${TAILLE_MAX_CORPS} octets.`, limites);
  let args: unknown = {};
  if (texte.trim()) {
    try {
      args = JSON.parse(texte);
    } catch {
      return erreur(400, "json_invalide", "Le corps doit être un objet JSON (les arguments de l'outil).", limites);
    }
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) return erreur(400, "json_invalide", "Le corps doit être un objet JSON (les arguments de l'outil).", limites);

  const msg: RpcMsg = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: nom, arguments: args as Record<string, unknown> } };
  const r = (await handle(msg, estAppelPublic(a, true), a)) as ReponseRpc;
  return reponseAppel(nom, r, limites);
}

function erreurRpc(e: { code: number; message: string }, limites: Entetes): Response {
  if (e.code === -32602) return erreur(404, "outil_inconnu", e.message, limites);
  if (e.code === CODE_FONCTION_NON_INCLUSE) return erreur(403, "fonction_non_incluse", e.message, limites);
  if (e.code === -32004) return erreur(403, "entreprise_suspendue", e.message, limites);
  return erreur(400, "echec_outil", e.message, limites);
}

/** Réponse JSON-RPC de tools/call → HTTP (fonction pure, testée). */
export function reponseAppel(nom: string, r: ReponseRpc, limites: Entetes = {}): Response {
  if (!r) return erreur(500, "erreur_interne", "Aucune réponse du serveur.", limites);
  if (r.error) return erreurRpc(r.error, limites);
  const contenu = r.result?.content ?? [];
  const texte = contenu.find((c) => c.type === "text")?.text ?? "";
  const resultat = contenuDe(texte);
  const images = contenu.filter((c) => c.type === "image" && c.data).map((c) => ({ mimeType: c.mimeType, base64: c.data }));
  if (r.result?.isError) {
    const message =
      resultat && typeof resultat === "object" && typeof (resultat as { error?: unknown }).error === "string"
        ? (resultat as { error: string }).error
        : typeof resultat === "string" ? resultat.replace(/^Erreur : /, "") : "L'outil a échoué.";
    return erreur(400, "echec_outil", message.slice(0, 2000), limites, { outil: nom, resultat });
  }
  if (resultat && typeof resultat === "object" && (resultat as { en_attente?: unknown }).en_attente === true) {
    const p = resultat as { action_id?: string; message?: string };
    return ok(202, { ok: true, outil: nom, enAttente: true, actionId: p.action_id ?? null, message: p.message ?? "", resultat }, limites);
  }
  return ok(200, { ok: true, outil: nom, enAttente: false, resultat, ...(images.length ? { images } : {}) }, limites);
}
