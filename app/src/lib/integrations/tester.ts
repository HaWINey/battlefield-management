import type { ConfigsIntegration } from "@/lib/organisation/integrations";
import { verifierUrl } from "@/lib/marque/site-sur";

/**
 * « Tester » de la page Paramètres → Intégrations (lot I0) : UNE lecture simple de l'API, rien n'est envoyé ni modifié.
 * Les URL saisies par une entreprise passent par verifierUrl (adresse publique seulement : jamais le réseau interne).
 * Le message renvoyé ne contient jamais de secret (statut HTTP et nombre d'éléments seulement).
 */

export interface Verdict {
  ok: boolean;
  message: string;
}

const DELAI = 15_000;

async function lire(url: string, headers: Record<string, string>): Promise<{ status: number; corps: unknown }> {
  const res = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(DELAI), cache: "no-store" });
  const texte = await res.text().catch(() => "");
  let corps: unknown = null;
  try {
    corps = texte ? JSON.parse(texte) : null;
  } catch {
    /* non JSON */
  }
  return { status: res.status, corps };
}

const refus = (status: number): Verdict =>
  status === 401 || status === 403
    ? { ok: false, message: `Clé refusée par le service (HTTP ${status}).` }
    : { ok: false, message: `Réponse inattendue du service (HTTP ${status}).` };

const base = async (url: string | undefined): Promise<string> => (await verifierUrl(url ?? "")).toString().replace(/\/$/, "");

/** Postiz : liste des canaux connectés (GET /integrations de l'API publique). */
export async function testerPostiz(c: ConfigsIntegration["postiz"]): Promise<Verdict> {
  if (!c.apiKey) return { ok: false, message: "Clé d'API manquante." };
  const r = await lire(`${await base(c.apiUrl)}/integrations`, { Authorization: c.apiKey, Accept: "application/json" });
  if (r.status !== 200) return refus(r.status);
  const n = Array.isArray(r.corps) ? r.corps.length : null;
  return { ok: true, message: n === null ? "Connexion réussie." : `Connexion réussie : ${n} canal(aux) connecté(s).` };
}

/** ChatbotX : une page de conversations (lecture). */
export async function testerChatbotx(c: ConfigsIntegration["chatbotx"]): Promise<Verdict> {
  if (!c.apiKey) return { ok: false, message: "Jeton d'API manquant." };
  const r = await lire(`${await base(c.apiUrl)}/v1/conversations?perPage=1`, { Authorization: `Bearer ${c.apiKey}`, Accept: "application/json" });
  if (r.status !== 200) return refus(r.status);
  return { ok: true, message: "Connexion réussie." };
}

/** Twilio : lecture du compte (GET /Accounts/<sid>.json). */
export async function testerTwilio(c: ConfigsIntegration["twilio"]): Promise<Verdict> {
  if (!c.sid || !c.token) return { ok: false, message: "SID ou jeton manquant." };
  if (!/^AC[0-9a-fA-F]{32}$/.test(c.sid)) return { ok: false, message: "Account SID invalide (commence par AC, 34 caractères)." };
  const r = await lire(`https://api.twilio.com/2010-04-01/Accounts/${c.sid}.json`, {
    Authorization: "Basic " + Buffer.from(`${c.sid}:${c.token}`).toString("base64"),
    Accept: "application/json",
  });
  if (r.status !== 200) return refus(r.status);
  const statut = (r.corps as { status?: string } | null)?.status;
  return statut && statut !== "active"
    ? { ok: false, message: `Compte Twilio ${statut} (pas actif).` }
    : { ok: true, message: "Connexion réussie : compte Twilio actif." };
}
