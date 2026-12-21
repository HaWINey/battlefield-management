import { journal } from "@/lib/journal";
import { urlApp } from "@/lib/config/url-app";
/**
 * Couche IA UNIQUE du CRM (P7, 2026-11-06).
 * Fournisseurs : OpenRouter (défaut) ou Claude/Anthropic direct ; getLlm() choisit selon LLM_PROVIDER.
 * TOUT appel OpenRouter (texte, vision) passe par appelOpenRouterChat() : délai max, un nouvel essai
 * sur surcharge (429/5xx/réseau, jamais sur 402 crédit épuisé), coût réel journalisé et cumulé par
 * mois (AppSetting « ia:cout:AAAA-MM », visible dans /api/health). Ollama retiré le 2026-10-01.
 */

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmCompleteOptions {
  /** Nom de l'outil appelant (journal + coûts), ex. « ia-leads », « analyste ». */
  outil?: string;
  system?: string;
  messages: LlmMessage[];
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export interface LlmProvider {
  readonly name: string;
  complete(opts: LlmCompleteOptions): Promise<string>;
}

/** Fournisseur Claude / Anthropic (API Messages). */
class AnthropicProvider implements LlmProvider {
  readonly name = "claude";
  private readonly apiKey: string;
  private readonly model: string;

  constructor() {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error("ANTHROPIC_API_KEY manquant dans l'environnement.");
    this.apiKey = key;
    this.model = process.env.AI_MODEL ?? "claude-opus-4-6";
  }

  async complete({ outil, system, messages, temperature, maxTokens }: LlmCompleteOptions): Promise<string> {
    await verifierAvantAppelIa(outil ?? "claude");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      // Filtrer les messages system hors du tableau messages (Anthropic utilise un champ séparé)
      const apiMessages = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: m.content }));

      const body: Record<string, unknown> = {
        model: this.model,
        max_tokens: maxTokens ?? 700,
        temperature: temperature ?? 0.3,
        messages: apiMessages,
      };
      if (system) {
        body.system = system;
      }

      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": this.apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const t = await res.text().catch(() => "");
        throw new Error(`Anthropic ${res.status} ${t.slice(0, 300)}`.trim());
      }

      const data = await res.json();
      const content = data?.content;
      if (Array.isArray(content) && content.length > 0) {
        return content[0].text ?? "";
      }
      return "";
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Fournisseur OpenRouter (API compatible OpenAI, accès multi-modèles). */
class OpenRouterProvider implements LlmProvider {
  readonly name = "openrouter";
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly outilParDefaut: string;

  constructor(model?: string, timeoutMs = 30000, outilParDefaut = "ia") {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) throw new Error("OPENROUTER_API_KEY manquant dans l'environnement.");
    this.model = model ?? process.env.AI_MODEL ?? "anthropic/claude-sonnet-4-5";
    this.timeoutMs = timeoutMs;
    this.outilParDefaut = outilParDefaut;
  }

  async complete({ outil, system, messages, json, temperature, maxTokens }: LlmCompleteOptions): Promise<string> {
    const apiMessages: MessageOpenRouter[] = [];
    if (system) apiMessages.push({ role: "system", content: system });
    for (const m of messages) {
      if (m.role !== "system") apiMessages.push({ role: m.role, content: m.content });
    }
    const r = await appelOpenRouterChat({
      outil: outil ?? this.outilParDefaut,
      model: this.model,
      messages: apiMessages,
      maxTokens: maxTokens ?? 700,
      temperature: temperature ?? 0.3,
      json,
      timeoutMs: this.timeoutMs,
    });
    // JSON coupé par max_tokens = invalide à coup sûr → message explicite
    if (json && r.finishReason === "length") {
      throw new Error("Réponse de l'IA tronquée (trop longue) — réduis le nombre d'options ou découpe le projet en plusieurs soumissions.");
    }
    return r.contenu;
  }
}

let cached: LlmProvider | null = null;

/** Fournisseur IA courant, choisi par LLM_PROVIDER (défaut : openrouter). */
export function getLlm(): LlmProvider {
  if (cached) return cached;
  const provider = (process.env.LLM_PROVIDER ?? "openrouter").toLowerCase();
  if (provider === "claude" || provider === "anthropic") {
    cached = new AnthropicProvider();
    return cached;
  }
  if (provider === "openrouter") {
    cached = new OpenRouterProvider(undefined, 30000, "ia-leads");
    return cached;
  }
  throw new Error(`Fournisseur LLM inconnu : ${provider} (openrouter | claude ; Ollama retiré le 2026-10-01)`);
}

let cachedAssistant: LlmProvider | null = null;

/**
 * IA d'Jean (textos et courriels aux leads) : ASSISTANT_MODEL, défaut Claude Sonnet 5 sur OpenRouter (2026-11-22,
 * même modèle que l'agent Messenger de ChatbotX ; avant : AI_MODEL, Sonnet 4.5). Fournisseur « claude » : getLlm().
 */
export function getAssistantLlm(): LlmProvider {
  if (cachedAssistant) return cachedAssistant;
  const provider = (process.env.LLM_PROVIDER ?? "openrouter").toLowerCase();
  if (provider !== "openrouter") return getLlm();
  cachedAssistant = new OpenRouterProvider(process.env.ASSISTANT_MODEL || "anthropic/claude-sonnet-5", 45000, "ia-leads");
  return cachedAssistant;
}

let cachedAnalyst: LlmProvider | null = null;

/**
 * IA de l'analyste d'affaires (page Analytique) — via OpenRouter, indépendante
 * du LLM d'Jean (LLM_PROVIDER). Modèle : OPENROUTER_MODEL.
 */
export function getAnalystLlm(): LlmProvider {
  if (cachedAnalyst) return cachedAnalyst;
  cachedAnalyst = new OpenRouterProvider(
    process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5",
    120000,
    "analyste",
  );
  return cachedAnalyst;
}

/** Extrait le premier objet JSON d'une réponse (robuste si le modèle ajoute du texte). */
export function extractJson<T = unknown>(text: string): T | null {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

// ─── OpenRouter : plomberie partagée (clé, en-têtes, crédit épuisé) ──────────
// Ajouts seulement : les fournisseurs ci-dessus restent inchangés. Utilisé par
// le client d'images (lib/openrouter-images.ts) et par les messages d'erreur
// des outils IA.

export const OPENROUTER_BASE = "https://openrouter.ai/api/v1";

/** En-têtes d'un appel OpenRouter — même clé (OPENROUTER_API_KEY) et mêmes en-têtes que les autres outils. */
export function enTetesOpenRouter(cle?: string): Record<string, string> {
  const key = cle || process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY non configurée.");
  return {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    "HTTP-Referer": urlApp(),
    "X-Title": "Battlefield Management CRM",
  };
}

/**
 * Vrai si l'erreur vient d'un crédit OpenRouter épuisé (HTTP 402). Les trois
 * clients (OpenRouterProvider, receipt-ai, lead-scan-ai) lèvent tous
 * « OpenRouter 402 … » : on les reconnaît sans toucher à leur code d'appel.
 */
export function estCreditEpuise(e: unknown): boolean {
  return /\bOpenRouter 402\b/.test(e instanceof Error ? e.message : String(e));
}

/**
 * Message d'erreur IA adapté à l'outil (`outil` = « le scan de factures »,
 * « l'estimation de coûts »…). Crédit épuisé → message clair ; sinon le
 * message d'origine, inchangé.
 */
export function messageErreurIa(e: unknown, outil: string): string {
  if (estCreditEpuise(e)) {
    return `Crédit IA (OpenRouter) épuisé — ${outil} est indisponible pour le moment. Rien n'a été facturé. Prévenez le propriétaire du compte OpenRouter.`;
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * Module 13 R10 : AVANT tout appel au modèle — fonction IA de l'outil incluse, budget du mois de l'organisation non
 * atteint, appel du jour réservé (lib/acces/quotas.ts). Refus = exception, AUCUN appel (aucun coût). Organisation sans
 * limite (Exemple) : seule la lecture (en cache) des droits, aucun comptage.
 */
export async function verifierAvantAppelIa(outil: string): Promise<void> {
  const [{ verifierAppelIa }, { fonctionDeOutilIa }] = await Promise.all([import("@/lib/acces/quotas"), import("@/lib/acces/fonctions")]);
  await verifierAppelIa(fonctionDeOutilIa(outil));
}

// ─── Appel OpenRouter unique (texte + vision) ────────────────────────────────

/**
 * Bloc de contenu d'un message. `file` = document joint tel quel (PDF : `file_data` en data URL
 * `data:application/pdf;base64,…`), lu par OpenRouter (texte + pages numérisées).
 */
export type BlocContenu =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "file"; file: { filename: string; file_data: string } };
export interface AppelOutil { id: string; type: "function"; function: { name: string; arguments: string } }
export interface MessageOpenRouter {
  role: "system" | "user" | "assistant" | "tool";
  content: string | BlocContenu[] | null;
  /** Message assistant qui appelle des outils (format OpenAI, relayé par OpenRouter). */
  tool_calls?: AppelOutil[];
  /** Réponse d'un outil. */
  tool_call_id?: string;
}
/** Définition d'outil (format OpenAI « function »). */
export interface OutilOpenRouter { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }

export interface AppelOpenRouter {
  outil: string;
  model: string;
  messages: MessageOpenRouter[];
  maxTokens: number;
  temperature?: number;
  json?: boolean;
  timeoutMs?: number;
  /** Outils que le modèle peut appeler (la boucle d'exécution est chez l'appelant). */
  tools?: OutilOpenRouter[];
  /** Clé OpenRouter dédiée (ex. visualiseur du site, plafonnée par jour). Défaut : OPENROUTER_API_KEY. */
  cleApi?: string;
  /** Routage des fournisseurs OpenRouter (ex. `{ data_collection: "deny" }`). */
  provider?: Record<string, unknown>;
  /** Nombre d'essais (défaut 2 : un nouvel essai sur surcharge ou coupure). 1 = délai total borné par timeoutMs. */
  essais?: number;
}

export interface ReponseOpenRouter {
  contenu: string;
  finishReason: string | null;
  coutUsd: number | null;
  jetons: { entree: number | null; sortie: number | null };
  /** Appels d'outils demandés par le modèle (vide sinon). */
  appelsOutils: AppelOutil[];
}

const ESSAIS_OPENROUTER = 2;
const REESSAYABLE = new Set([408, 429, 500, 502, 503, 504]);
const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Appel chat OpenRouter. Les erreurs gardent le format « OpenRouter <statut> … » (reconnu par
 * estCreditEpuise / messageErreurIa). Un seul nouvel essai, après 1,5 s, sur surcharge ou coupure réseau.
 */
export async function appelOpenRouterChat(a: AppelOpenRouter): Promise<ReponseOpenRouter> {
  await verifierAvantAppelIa(a.outil);
  const corps = JSON.stringify({
    model: a.model,
    max_tokens: a.maxTokens,
    temperature: a.temperature ?? 0.3,
    messages: a.messages,
    usage: { include: true }, // OpenRouter renvoie le coût réel (usage.cost, USD)
    ...(a.json ? { response_format: { type: "json_object" } } : {}),
    ...(a.tools?.length ? { tools: a.tools } : {}),
    ...(a.provider ? { provider: a.provider } : {}),
  });
  const debut = Date.now();
  let derniere: unknown;
  const essais = Math.max(1, a.essais ?? ESSAIS_OPENROUTER);
  for (let essai = 1; essai <= essais; essai++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), a.timeoutMs ?? 30000);
    try {
      const res = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
        method: "POST",
        headers: enTetesOpenRouter(a.cleApi),
        signal: controller.signal,
        body: corps,
      });
      if (!res.ok) {
        const t = await res.text().catch(() => "");
        const err = new Error(`OpenRouter ${res.status} ${t.slice(0, 300)}`.trim());
        if (REESSAYABLE.has(res.status) && essai < essais) {
          derniere = err;
          journal.warn(`[ia] ${a.outil} : OpenRouter ${res.status}, nouvel essai`);
          await attendre(1500);
          continue;
        }
        journal.error(`[ia] ${a.outil} : échec ${res.status} (${a.model})`);
        throw err;
      }
      const data = await res.json();
      const choice = data?.choices?.[0];
      const usage = data?.usage ?? {};
      const coutUsd = typeof usage.cost === "number" ? usage.cost : null;
      const r: ReponseOpenRouter = {
        contenu: choice?.message?.content ?? "",
        finishReason: choice?.finish_reason ?? null,
        coutUsd,
        jetons: { entree: usage.prompt_tokens ?? null, sortie: usage.completion_tokens ?? null },
        appelsOutils: Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [],
      };
      journal.info(`[ia] ${a.outil}`, { modele: a.model, ms: Date.now() - debut, coutUsd, jetons: r.jetons, essais: essai });
      if (coutUsd) void enregistrerCoutIa(a.outil, coutUsd);
      return r;
    } catch (e) {
      const reseau = (e as Error)?.name === "AbortError" || (e as Error)?.name === "TypeError";
      if (reseau && essai < essais) {
        derniere = e;
        journal.warn(`[ia] ${a.outil} : ${(e as Error).name === "AbortError" ? "délai dépassé" : "erreur réseau"}, nouvel essai`);
        await attendre(1500);
        continue;
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw derniere;
}

// ─── Génération d'image (API Images d'OpenRouter) ─────────────────────────────

export interface AppelImageOpenRouter {
  outil: string;
  model: string;
  prompt: string;
  /** Image de référence (data URI) pour une retouche. */
  reference?: string;
  aspectRatio?: string;
  timeoutMs?: number;
  cleApi?: string;
  /** En-têtes d'identification (HTTP-Referer / X-Title) propres à l'outil. */
  referer?: string;
  titre?: string;
  /** Routage des fournisseurs (l'API Images accepte `data_collection`, `zdr`, `only`…). */
  provider?: Record<string, unknown>;
}

/**
 * POST /api/v1/images (doc OpenRouter « Image generation », vérifiée le 2026-11-10) : la réponse porte
 * l'image en base64 dans data[0].b64_json et le coût réel dans usage.cost. Facturation tout ou rien :
 * une génération qui échoue (502) n'est pas facturée. Un seul nouvel essai sur 5xx, aucun sur 4xx.
 */
export async function appelOpenRouterImage(a: AppelImageOpenRouter): Promise<{ image: Buffer; mediaType: string | null; coutUsd: number | null }> {
  await verifierAvantAppelIa(a.outil);
  const corps = JSON.stringify({
    model: a.model,
    prompt: a.prompt,
    n: 1,
    ...(a.aspectRatio ? { aspect_ratio: a.aspectRatio } : {}),
    ...(a.reference ? { input_references: [{ type: "image_url", image_url: { url: a.reference } }] } : {}),
    ...(a.provider ? { provider: a.provider } : {}),
  });
  const enTetes = enTetesOpenRouter(a.cleApi);
  if (a.referer) enTetes["HTTP-Referer"] = a.referer;
  if (a.titre) enTetes["X-Title"] = a.titre;
  const debut = Date.now();
  let derniere: unknown;
  for (let essai = 1; essai <= 2; essai++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), a.timeoutMs ?? 60000);
    try {
      const res = await fetch(`${OPENROUTER_BASE}/images`, { method: "POST", headers: enTetes, signal: controller.signal, body: corps });
      if (!res.ok) {
        const t = await res.text().catch(() => "");
        const err = new Error(`OpenRouter ${res.status} ${t.slice(0, 300)}`.trim());
        if (res.status >= 500 && essai < 2) {
          derniere = err;
          journal.warn(`[ia] ${a.outil} : OpenRouter ${res.status}, nouvel essai`);
          await attendre(1500);
          continue;
        }
        journal.error(`[ia] ${a.outil} : échec ${res.status} (${a.model})`);
        throw err;
      }
      const data = await res.json();
      const b64 = data?.data?.[0]?.b64_json;
      if (typeof b64 !== "string" || !b64) throw new Error("OpenRouter : réponse sans image");
      const coutUsd = typeof data?.usage?.cost === "number" ? data.usage.cost : null;
      journal.info(`[ia] ${a.outil}`, { modele: a.model, ms: Date.now() - debut, coutUsd, essais: essai });
      if (coutUsd) void enregistrerCoutIa(a.outil, coutUsd);
      return { image: Buffer.from(b64, "base64"), mediaType: data.data[0].media_type ?? null, coutUsd };
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw new Error("OpenRouter : délai dépassé pour la génération d'image");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw derniere;
}

/**
 * POST /api/v1/images BRUT (corps déjà formé, plusieurs références possibles) pour les rendus (lib/openrouter-images.ts) :
 * même contrôle que tout appel IA AVANT la requête (fonction du forfait, budget du mois, appel du jour réservé). La
 * lecture de la réponse, le coût (`enregistrerCoutIa`) et les messages d'erreur restent à l'appelant.
 */
export async function requeteImagesOpenRouter(outil: string, corps: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  await verifierAvantAppelIa(outil);
  return fetch(`${OPENROUTER_BASE}/images`, { method: "POST", headers: enTetesOpenRouter(), signal, body: JSON.stringify(corps) });
}

/**
 * Cumul mensuel du coût IA (USD), atomique : AppSetting « ia:cout:AAAA-MM » et « ia:cout:AAAA-MM:<outil> »,
 * PAR ORGANISATION (étape 7, lot 6 : organisation active de l'appelant ; Exemple = opératrice, comme avant).
 */
export async function enregistrerCoutIa(outil: string, coutUsd: number, maintenant = new Date()): Promise<void> {
  if (!(coutUsd > 0)) return;
  try {
    const { sqlOrg } = await import("@/lib/prisma");
    const { getOrgId } = await import("@/lib/organisation/contexte");
    const organizationId = await getOrgId();
    const mois = maintenant.toISOString().slice(0, 7);
    // Import de l'historique : visible par outil, mais HORS du total du mois (son enveloppe à part, lib/acces/quotas.ts).
    const { fonctionDeOutilIa } = await import("@/lib/acces/fonctions");
    const historique = fonctionDeOutilIa(outil) === "import_historique";
    for (const key of historique ? [`ia:cout:${mois}:${outil}`] : [`ia:cout:${mois}`, `ia:cout:${mois}:${outil}`]) {
      await sqlOrg(organizationId).$executeRaw`
        INSERT INTO "AppSetting" ("organizationId", key, value) VALUES (${organizationId}, ${key}, ${String(coutUsd)})
        ON CONFLICT ("organizationId", key) DO UPDATE SET value = (COALESCE(NULLIF("AppSetting".value, ''), '0')::numeric + ${coutUsd})::text`;
    }
    if (historique) {
      const { enregistrerCoutHistorique } = await import("@/lib/acces/quotas");
      await enregistrerCoutHistorique(organizationId, coutUsd);
      return;
    }
    // Module 13 R10 : alerte à 80 % / 100 % du budget du mois (organisations avec budget seulement).
    const { suivreBudgetIa } = await import("@/lib/acces/quotas");
    await suivreBudgetIa(organizationId, coutUsd, maintenant).catch((e) => journal.warn("[ia] suivi du budget impossible", e));
  } catch (e) {
    journal.warn("[ia] cumul des coûts impossible", e);
  }
}

/**
 * Coût IA cumulé du mois (USD) et détail par outil : organisation active, ou toute la PLATEFORME
 * (somme de toutes les organisations, /api/health) avec { plateforme: true }.
 */
export async function coutIaDuMois(maintenant = new Date(), opts: { plateforme?: boolean } = {}): Promise<{ totalUsd: number; parOutil: Record<string, number> }> {
  const { prisma, prismaPlateforme } = await import("@/lib/prisma");
  const mois = maintenant.toISOString().slice(0, 7);
  let lignes: { key: string; value: string }[];
  if (opts.plateforme) {
    lignes = await prismaPlateforme.$queryRaw<{ key: string; value: string }[]>`
      SELECT key, sum(COALESCE(NULLIF(value, ''), '0')::numeric)::text AS value
        FROM "AppSetting" WHERE key LIKE ${`ia:cout:${mois}%`} GROUP BY key`;
  } else {
    const { reglagesOrg } = await import("@/lib/reglages");
    lignes = await (await reglagesOrg()).parPrefixe(`ia:cout:${mois}`);
  }
  const parOutil: Record<string, number> = {};
  let totalUsd = 0;
  for (const l of lignes) {
    const v = Number(l.value) || 0;
    if (l.key === `ia:cout:${mois}`) totalUsd = v;
    else parOutil[l.key.slice(`ia:cout:${mois}:`.length)] = Math.round(v * 10000) / 10000;
  }
  return { totalUsd: Math.round(totalUsd * 10000) / 10000, parOutil };
}
