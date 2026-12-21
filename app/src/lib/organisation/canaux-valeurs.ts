/**
 * Canaux entrants (audit « 2e organisation », lot 11) : fonctions PURES, sans base — normalisation des valeurs et
 * valeurs actuelles de l'opératrice. La résolution canal → organisation est dans canaux.ts.
 */

export const TYPES_CANAL = ["TWILIO_NUMERO", "SITE_ORIGINE", "CHATBOTX_COMPTE", "META_PAGE", "GMAIL_BOITE"] as const;
export type TypeCanal = (typeof TYPES_CANAL)[number];

export const LIBELLE_CANAL: Record<TypeCanal, string> = {
  TWILIO_NUMERO: "Numéro de textos (Twilio)",
  SITE_ORIGINE: "Site web (formulaire)",
  CHATBOTX_COMPTE: "Compte ChatbotX (Messenger / Instagram)",
  META_PAGE: "Page Facebook (Lead Ads)",
  GMAIL_BOITE: "Boîte courriel",
};

export const estTypeCanal = (t: unknown): t is TypeCanal => typeof t === "string" && (TYPES_CANAL as readonly string[]).includes(t);

/** Numéro → E.164 (+1 pour 10 chiffres nord-américains) ; null si ce n'est pas un numéro. */
export function normaliserNumero(brut: string): string | null {
  const t = brut.trim();
  const d = t.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  if (t.startsWith("+") && d.length >= 8 && d.length <= 15) return `+${d}`;
  return null;
}

/** Hôte d'un site (« https://www.Site.ca/x », « site.ca ») → « site.ca » (minuscules, sans « www. », port gardé). */
export function normaliserHote(brut: string): string | null {
  const t = brut.trim();
  if (!t || t === "null") return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
    const h = u.host.toLowerCase().replace(/^www\./, "");
    return /^[a-z0-9.-]+(:\d+)?$/.test(h) && h.length <= 253 ? h : null;
  } catch {
    return null;
  }
}

/** Valeur normalisée d'un canal ; null = valeur invalide (le canal est alors inconnu → rejet). */
export function normaliserValeurCanal(type: TypeCanal, brut: string | null | undefined): string | null {
  const t = (brut ?? "").trim();
  if (!t) return null;
  switch (type) {
    case "TWILIO_NUMERO":
      return normaliserNumero(t);
    case "SITE_ORIGINE":
      return normaliserHote(t);
    case "GMAIL_BOITE": {
      const c = t.toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) && c.length <= 254 ? c : null;
    }
    case "CHATBOTX_COMPTE":
    case "META_PAGE":
      return /^[\w.-]{1,100}$/.test(t) ? t : null;
  }
}

type Env = Record<string, string | undefined>;

/**
 * Valeurs des canaux ACTUELS de l'opératrice, lues des MÊMES variables que integrationDe(opératrice)
 * (lib/organisation/integrations.ts : TWILIO_FROM_NUMBER, META_PAGE_ID) et du site public de Exemple (TURNSTILE_HOSTNAMES,
 * défaut exemple-construction.ca ; VISUALISEUR_SITE_URL). Servent au SEMIS implicite : tant que l'opératrice n'a aucune ligne
 * CanalEntrant d'un type, ces valeurs-là lui restent attribuées (comportement d'avant, rendu explicite).
 * ChatbotX : aucune valeur (une demande SANS compte reste celle de l'opératrice, détentrice du jeton) ; Gmail : les
 * boîtes sont lues PAR organisation (lib/courriel/boite.ts), aucune résolution à faire.
 */
export function valeursOperatrice(type: TypeCanal, env: Env = process.env): string[] {
  const liste = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
  switch (type) {
    case "TWILIO_NUMERO":
      return liste([env.TWILIO_FROM_NUMBER ? normaliserNumero(env.TWILIO_FROM_NUMBER) : null]);
    case "META_PAGE":
      return liste([env.META_PAGE_ID ? normaliserValeurCanal("META_PAGE", env.META_PAGE_ID) : null]);
    case "SITE_ORIGINE":
      return liste([
        ...(env.TURNSTILE_HOSTNAMES || "exemple-construction.ca").split(",").map((h) => normaliserHote(h)),
        normaliserHote(env.VISUALISEUR_SITE_URL || "https://exemple-construction.ca"),
      ]);
    case "CHATBOTX_COMPTE":
    case "GMAIL_BOITE":
      return [];
  }
}

/**
 * Hôte du SITE qui a posté (en-tête Origin posé par le navigateur, sinon X-Forwarded-Host) ; null = appel machine
 * (n8n, cron : aucun en-tête de site) ou appel venu du CRM lui-même (AUTH_URL).
 */
export function hoteDuSite(entetes: Headers, env: Env = process.env): string | null {
  const brut = entetes.get("origin") || entetes.get("x-forwarded-host") || "";
  const h = normaliserHote(brut);
  if (!h) return null;
  const crm = env.AUTH_URL ? normaliserHote(env.AUTH_URL) : null;
  return h === crm ? null : h;
}

/** Valeur masquée pour le journal (jamais un numéro de client en entier). */
export function masquerValeur(v: string): string {
  return v.length <= 4 ? "…" : `…${v.slice(-4)}`;
}
