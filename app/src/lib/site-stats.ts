// Statistiques du site exemple-construction.ca : fonctions pures (testées dans site-stats.test.ts).
// La collecte et le rapport (base de données) sont dans src/server/site-stats.ts.

/** Robots, aperçus de liens et navigateurs automatisés : jamais comptés. */
const ROBOT =
  /bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|whatsapp|python|curl|wget|httpclient|node-fetch|axios|go-http|java\/|playwright|puppeteer|phantom|selenium|monitor|uptime/i;

export function estRobot(ua: string | null | undefined): boolean {
  if (!ua || ua.length < 20) return true;
  return ROBOT.test(ua);
}

export type Appareil = "mobile" | "tablette" | "ordinateur";

/** D'après la largeur de la fenêtre envoyée par le navigateur (repli : l'agent utilisateur). */
export function appareil(largeur: unknown, ua?: string | null): Appareil {
  const w = typeof largeur === "number" && Number.isFinite(largeur) ? largeur : 0;
  if (w > 0) return w < 768 ? "mobile" : w < 1024 ? "tablette" : "ordinateur";
  if (ua && /iPad|Tablet/i.test(ua)) return "tablette";
  if (ua && /Mobi|Android|iPhone/i.test(ua)) return "mobile";
  return "ordinateur";
}

export interface OrigineBrute {
  /** domaine du référent (document.referrer) au début de la session */
  ref?: string | null;
  us?: string | null; // utm_source
  um?: string | null; // utm_medium
  uc?: string | null; // utm_campaign
  /** présence d'un identifiant de clic (la valeur n'est jamais envoyée) */
  gclid?: boolean;
  fbclid?: boolean;
}

export const CANAUX = [
  "Google Ads",
  "Facebook / Instagram (pub)",
  "Google",
  "Facebook / Instagram",
  "Bing / autres moteurs",
  "IA (ChatGPT, Perplexity…)",
  "Courriel / texto",
  "Autre site",
  "Direct",
] as const;
export type Canal = (typeof CANAUX)[number];

const PAYANT = /^(cpc|ppc|paid|paidsocial|paid_social|paid-social|ads?|display|cpm)$/i;

/** Canal d'arrivée de la session, à partir des utm_*, des identifiants de clic et du référent. */
export function canal(o: OrigineBrute): Canal {
  const us = (o.us ?? "").toLowerCase().trim();
  const um = (o.um ?? "").toLowerCase().trim();
  const ref = (o.ref ?? "").toLowerCase().replace(/^www\./, "");

  if (o.gclid || (/google/.test(us) && PAYANT.test(um))) return "Google Ads";
  if (o.fbclid && !ref) return "Facebook / Instagram (pub)";
  if (/^(facebook|fb|instagram|ig|meta)$/.test(us) && (PAYANT.test(um) || !um)) return "Facebook / Instagram (pub)";
  if (/^(email|e-mail|courriel|sms|texto)$/.test(um) || /^(email|courriel|sms|texto)$/.test(us)) return "Courriel / texto";
  if (us === "chatgpt.com" || /chatgpt|openai|perplexity|claude|gemini|copilot/.test(us)) return "IA (ChatGPT, Perplexity…)";

  if (ref) {
    if (/(^|\.)google\.[a-z.]+$/.test(ref)) return "Google";
    if (/(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|messenger\.com)$/.test(ref)) {
      return o.fbclid ? "Facebook / Instagram (pub)" : "Facebook / Instagram";
    }
    if (/(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/.test(ref)) {
      return "IA (ChatGPT, Perplexity…)";
    }
    if (/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org|qwant\.com|search\.brave\.com)$/.test(ref)) {
      return "Bing / autres moteurs";
    }
    if (/(gmail|outlook|mail\.yahoo|mail\.google)/.test(ref)) return "Courriel / texto";
    return "Autre site";
  }
  if (us) return "Autre site";
  if (o.fbclid) return "Facebook / Instagram (pub)";
  return "Direct";
}

/** Chemin propre : sans requête ni ancre, 200 caractères max, « / » par défaut. */
export function nettoyerChemin(p: unknown): string {
  if (typeof p !== "string" || !p.startsWith("/")) return "/";
  const c = p.split(/[?#]/)[0].replace(/\/{2,}/g, "/").slice(0, 200);
  return c.length > 1 ? c.replace(/\/$/, "").replace(/\.html$/, "") || "/" : "/";
}

/** Domaine seul d'un référent (null si absent, invalide ou interne). */
export function domaineReferent(ref: unknown, interne: string | null): string | null {
  if (typeof ref !== "string" || !ref) return null;
  let h = ref.trim().toLowerCase();
  try {
    if (/^https?:\/\//.test(h)) h = new URL(h).hostname;
  } catch {
    return null;
  }
  h = h.replace(/^www\./, "").slice(0, 100);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return null;
  if (interne && (h === interne || h.endsWith("." + interne))) return null;
  return h;
}

/** Texte court et propre (utm_*), null si vide. */
export function court(v: unknown, max = 100): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
  return s || null;
}

export const ID_VALIDE = /^[A-Za-z0-9-]{8,64}$/;

/** Date du jour à Québec (AAAA-MM-JJ). */
export function jourQuebec(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** « 2 min 05 s », « 45 s » */
export function formatDuree(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return `${m} min ${String(r).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}
