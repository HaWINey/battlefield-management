/**
 * Vérification Turnstile côté serveur (siteverify de Cloudflare), partagée par le formulaire du site
 * (/api/leads/intake, action « lead ») et le visualiseur (action « visualiseur »).
 * Le code décide : `success` ET `hostname` attendu ET `action` attendue, sinon refus.
 * Sans clé secrète, sans jeton, Cloudflare injoignable ou réponse illisible : refus (garde-fou en panne = blocage).
 */
import { journal } from "@/lib/journal";

/** Domaines acceptés (TURNSTILE_HOSTNAMES, séparés par des virgules ; défaut : exemple-construction.ca). */
export function domainesTurnstile(): string[] {
  return (process.env.TURNSTILE_HOSTNAMES || "exemple-construction.ca").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

interface ReponseSiteverify { success?: unknown; hostname?: unknown; action?: unknown; "error-codes"?: unknown }

/** Vrai seulement si Cloudflare confirme le jeton pour ce domaine et cette action. */
export function verdictTurnstile(data: ReponseSiteverify, action: string, domaines = domainesTurnstile()): boolean {
  if (data.success !== true) return false;
  if (typeof data.hostname !== "string" || !domaines.includes(data.hostname.toLowerCase())) return false;
  return data.action === action;
}

export async function verifierTurnstile(jeton: unknown, ip: string | null, action: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || typeof jeton !== "string" || !jeton || jeton.length > 4096) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: jeton, ...(ip && ip !== "inconnue" && ip !== "sans-cf" ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as ReponseSiteverify;
    const ok = verdictTurnstile(data, action);
    if (!ok) journal.warn(`[turnstile] jeton refusé (action attendue ${action})`, { success: data.success, hostname: data.hostname, action: data.action });
    return ok;
  } catch (e) {
    journal.error("[turnstile] Cloudflare injoignable : refus", (e as Error).message);
    return false;
  }
}
