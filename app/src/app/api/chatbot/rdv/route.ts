/**
 * Serveur d'outils (MCP, JSON-RPC sans état) réservé à l'agent IA des messages privés de ChatbotX.
 * Quatre outils seulement : créneaux libres, réservation, annulation, demande sans rendez-vous.
 * Accès : en-tête « Authorization: Bearer <CHATBOT_RDV_TOKEN> ». Sans jeton configuré, tout est refusé.
 * Ce jeton ne donne accès à RIEN d'autre du CRM (le connecteur complet est /api/mcp).
 */
import { NextResponse } from "next/server";
import { journal } from "@/lib/journal";
import { secretValide } from "@/lib/securite/secret";
import { annulerRdv, creneauxDisponibles, enregistrerDemande, reserverRdv, typeRdv } from "@/lib/chatbot/rdv";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { journaliserCanalInconnu, orgDeChatbotX } from "@/lib/organisation/canaux";
import { lireObjectifIa } from "@/lib/ia-leads/objectif-reglage";
import { MESSAGE_VISITE_INTERDITE, rappelTypeDm, typeRdvDm, visiteInterdite } from "@/lib/ia-leads/objectif";
import { outils } from "@/lib/chatbot/outils-rdv";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PROTOCOLE = "2024-11-05";

interface RpcMsg {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

/** Date du jour en mots (l'agent de ChatbotX ne la connaît pas : il en a besoin pour a_partir_du). */
function aujourdhuiQuebec(): string {
  const d = new Date();
  const mots = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(d);
  const iso = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return `${mots} (${iso})`;
}

async function executer(nom: string, args: Record<string, unknown>): Promise<unknown> {
  switch (nom) {
    case "creneaux_disponibles": {
      // Objectif « appel » = strict (2026-11-27) : une visite demandée reçoit des créneaux d'APPEL, avec le rappel.
      const demande = typeRdv(args.type);
      const objectif = await lireObjectifIa();
      const type = typeRdvDm(objectif, demande);
      const prefs = { jours: args.jours, moments: args.moments, a_partir_du: args.a_partir_du };
      const avecPrefs = [prefs.jours, prefs.moments, prefs.a_partir_du].some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)));
      const creneaux = await creneauxDisponibles(type, new Date(), prefs);
      if (creneaux.length === 0) {
        return {
          creneaux: [],
          consigne: avecPrefs
            ? "Aucun créneau ne respecte toutes ces préférences. Demande au client s'il peut élargir (un autre moment, d'autres jours ou une autre semaine), puis rappelle cet outil. Seulement s'il ne peut vraiment pas : enregistrer_demande."
            : "Aucun créneau libre. Utilise enregistrer_demande : l'équipe rappellera le client.",
        };
      }
      const rappel = rappelTypeDm(objectif, demande);
      return { aujourdhui: aujourdhuiQuebec(), creneaux, consigne: `${rappel ? rappel + " " : ""}Propose 2 ou 3 de ces créneaux en recopiant leur texte. Pour réserver, passe à reserver_rdv le texte exact du créneau choisi.` };
    }
    case "reserver_rdv":
      // Jamais de visite réservée par l'agent quand l'entreprise ne veut que des appels (décidé par le code).
      if (visiteInterdite(await lireObjectifIa(), typeRdv(args.type))) throw new Error(MESSAGE_VISITE_INTERDITE);
      return reserverRdv(args);
    case "annuler_rdv":
      return annulerRdv(args);
    case "enregistrer_demande":
      return enregistrerDemande(args);
    default:
      throw new Error(`Outil inconnu : ${nom}`);
  }
}

function resultat(id: RpcMsg["id"], data: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result: data };
}
function erreurRpc(id: RpcMsg["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

async function traiter(msg: RpcMsg): Promise<object | null> {
  const { method, id, params } = msg;
  const estNotification = id === undefined || id === null;
  switch (method) {
    case "initialize":
      return resultat(id, {
        protocolVersion: (params?.protocolVersion as string) || PROTOCOLE,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "Exemple — rendez-vous", version: "1.0.0" },
      });
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;
    case "ping":
      return resultat(id, {});
    case "tools/list":
      return resultat(id, { tools: outils(await lireObjectifIa()) });
    case "tools/call": {
      const nom = (params?.name as string) ?? "";
      const args = (params?.arguments as Record<string, unknown>) ?? {};
      try {
        const out = await executer(nom, args);
        journal.info(`[chatbot-rdv] ${nom} ok`);
        return resultat(id, { content: [{ type: "text", text: JSON.stringify(out) }], isError: false });
      } catch (e) {
        journal.warn(`[chatbot-rdv] ${nom} : ${(e as Error).message}`);
        return resultat(id, { content: [{ type: "text", text: `Erreur : ${(e as Error).message}` }], isError: true });
      }
    }
    default:
      if (estNotification) return null;
      return erreurRpc(id, -32601, `Méthode non supportée : ${method ?? "?"}`);
  }
}

async function _POST(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const jeton = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!secretValide(jeton, process.env.CHATBOT_RDV_TOKEN)) {
    return NextResponse.json(erreurRpc(null, -32001, "Non autorisé"), { status: 401 });
  }
  let corps: unknown;
  try {
    corps = await req.json();
  } catch {
    return NextResponse.json(erreurRpc(null, -32700, "JSON invalide"), { status: 400 });
  }
  if (Array.isArray(corps)) {
    return NextResponse.json(erreurRpc(null, -32600, "Lots non supportés"), { status: 400 });
  }
  const res = await traiter(corps as RpcMsg);
  if (res === null) return new NextResponse(null, { status: 202 });
  return NextResponse.json(res);
}

export function GET() {
  return new NextResponse("MCP: use POST (JSON-RPC).", { status: 405 });
}

/** Compte ChatbotX de l'appel (lot 11) : `?compte=` dans l'URL du serveur d'outils, ou en-tête `x-chatbotx-compte`. */
function compteChatbotX(req: Request): string | null {
  return new URL(req.url).searchParams.get("compte") || req.headers.get("x-chatbotx-compte");
}

export async function POST(a0: Parameters<typeof _POST>[0]) {
  // Sans compte : l'agent de l'opératrice. Compte inconnu : refusé, rien créé (jamais « par défaut chez Exemple »).
  const compte = compteChatbotX(a0);
  const org = await orgDeChatbotX(compte);
  if (!org) {
    journaliserCanalInconnu("CHATBOTX_COMPTE", compte, "chatbot-rdv");
    return NextResponse.json(erreurRpc(null, -32001, "Non autorisé"), { status: 401 });
  }
  return avecOrganisation(org, () => _POST(a0));
}
