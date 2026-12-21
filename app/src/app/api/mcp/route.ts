import { NextResponse } from "next/server";
import { urlMetadonneesRessource, utilisateurDuJeton } from "@/lib/mcp/oauth";
import { estAppelPublic, handle, MESSAGE_CONNECTEUR_SUSPENDU, orgDeLAcces, type Acces, type RpcMsg } from "@/lib/mcp/serveur";
import { organisationDisponible } from "@/lib/organisation/statut";
import { refusFonction } from "@/lib/acces/garde";
import { secretValide } from "@/lib/securite/secret";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Deux façons d'entrer :
 *  - MCP_TOKEN (Jarvis) : en-tête Bearer ou x-mcp-token ;
 *  - OAuth (Claude Cowork / claude.ai / Desktop) : jeton d'accès d'un SUPERADMIN/ADMIN, voir lib/mcp/oauth.ts.
 */
async function acces(req: Request): Promise<Acces | null> {
  const token = process.env.MCP_TOKEN;
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const alt = req.headers.get("x-mcp-token") ?? "";
  if (secretValide(bearer, token) || secretValide(alt, token)) return { mode: "jeton" };
  if (bearer) {
    const u = await utilisateurDuJeton(bearer).catch(() => null);
    if (u) return { mode: "oauth", userId: u.id, nom: u.name ?? u.email, orgId: u.orgId };
  }
  return null;
}

/**
 * Appel venu d'Internet ? Tout ce qui passe par le tunnel Cloudflare porte cf-ray /
 * cf-connecting-ip (posés par Cloudflare, impossibles à retirer côté client). Jarvis appelle
 * http://127.0.0.1:3010 directement, sans ces en-têtes. Les outils privateOnly sont refusés
 * et cachés pour tout appel public.
 */
/** Outils qui écrivent (créent, modifient, envoient, annulent, contrepassent…). */
const OUTIL_ECRITURE = /^(create|update|send|void|reverse|record|add|planifier|enregistrer|supprimer|modifier|creer|lier|chatbot_envoyer|chatbot_activer|chatbot_bot|fichier_vers)/;

function isPublic(req: Request): boolean {
  // Pas x-forwarded-for : Next.js l'ajoute lui-même à chaque requête, même locale.
  return ["cf-ray", "cf-connecting-ip", "cf-ipcountry", "cdn-loop"].some((h) => req.headers.has(h));
}

function rpcError(id: RpcMsg["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export async function POST(req: Request) {
  const a = await acces(req);
  if (!a) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Non autorisé" } },
      { status: 401, headers: { "WWW-Authenticate": `Bearer resource_metadata="${urlMetadonneesRessource()}", scope="crm"` } },
    );
  }

  // Module 13 R2/R6 : connecteur MCP non inclus dans l'accès de l'organisation du jeton → 403 (BETA : inclus depuis la décision de l'admin du 2026-11-16 ; désactivable par entreprise).
  const refusAcces = await refusFonction("mcp", req, orgDeLAcces(a));
  if (refusAcces) return refusAcces;
  // Module 13 R15/R17 : entreprise suspendue ou fermée → connecteur refusé.
  if (!(await organisationDisponible(orgDeLAcces(a)))) {
    return NextResponse.json(rpcError(null, -32004, MESSAGE_CONNECTEUR_SUSPENDU), { status: 403 });
  }

  // Jeton MCP via Internet : outils privateOnly cachés. OAuth (administrateur connecté) : TOUS les outils.
  const pub = estAppelPublic(a, isPublic(req));
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(rpcError(null, -32700, "JSON invalide"), { status: 400 });
  }

  // Lot (array) ou message unique.
  if (Array.isArray(body)) {
    const responses = (await Promise.all(body.map((m) => handle(m as RpcMsg, pub, a)))).filter((r): r is object => r !== null);
    if (responses.length === 0) return new NextResponse(null, { status: 202 });
    return NextResponse.json(responses);
  }

  const res = await handle(body as RpcMsg, pub, a);
  if (res === null) return new NextResponse(null, { status: 202 });
  return NextResponse.json(res);
}

// Le transport HTTP streamable peut ouvrir un GET pour un flux serveur→client :
// serveur sans état → non supporté.
export function GET() {
  return new NextResponse("MCP: use POST (JSON-RPC).", { status: 405 });
}
