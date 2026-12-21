import { enCacheParOrganisation } from "@/lib/cache/organisation";
import { journal } from "@/lib/journal";
/**
 * Meta (Facebook/Instagram) — Ads + Lead Ads.
 * - OAuth manuel via Graph API (jeton utilisateur longue durée ~60 jours)
 * - Synchronisation des métriques de campagnes dans AdInsight (ads_read)
 * - Page Facebook : détection + abonnement webhook « leadgen » (Lead Ads)
 * - Récupération d'un lead Lead Ads par leadgen_id
 *
 * Nécessite META_APP_ID / META_APP_SECRET dans .env. Optionnel :
 * META_AD_ACCOUNT_ID, META_PAGE_ID, META_SYSTEM_USER_TOKEN (jeton permanent
 * d'un System User Business Manager — remplace le jeton OAuth s'il est défini).
 */

import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { getAdTokens, saveAdTokens, type MetaTokens } from "@/lib/marketing/tokens";
import { leadsMeta } from "@/lib/marketing/reseaux";
import { enregistrerEntites, lireDate, plageSynchro, reessayer, remplacerPlage } from "@/lib/marketing/synchro-pub";

import { GRAPH, versionGraph } from "@/lib/marketing/meta-graph";
import { urlApp } from "@/lib/config/url-app";
const redirectUri = () => `${urlApp()}/api/auth/meta/callback`;

/** Permissions demandées à la connexion (mode Développement : pas d'App Review). */
export const META_SCOPES = [
  "ads_read",
  "read_insights",
  "leads_retrieval",
  "pages_show_list",
  "pages_manage_ads",
  "pages_read_engagement",
  "pages_manage_metadata",
  "business_management",
];

export function metaConfigured(): boolean {
  return Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);
}

export function buildMetaAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.META_APP_ID ?? "",
    redirect_uri: redirectUri(),
    state,
    scope: META_SCOPES.join(","),
    response_type: "code",
  });
  return `https://www.facebook.com/${versionGraph()}/dialog/oauth?${params}`;
}

export async function graphGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${GRAPH}/${path}?${new URLSearchParams(params)}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Meta ${path}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

/**
 * Jeton d'accès utilisateur/System User courant, ou null si non connecté.
 * META_SYSTEM_USER_TOKEN (permanent) a priorité sur le jeton OAuth stocké.
 */
export async function getMetaAccessToken(): Promise<string | null> {
  // Par integrationDe (jamais .env directement) : opératrice = jeton système de .env, sinon son jeton OAuth (inchangé) ;
  // autre organisation = jeton système de la plateforme SEULEMENT si elle a une liaison Meta ACTIVE (accès partenaire,
  // lot I3) — et les appelants ne lisent alors que SES numéros. Sans liaison : null, rien n'est lu.
  const cfg = await integrationDe(await getOrgId(), "meta");
  if (!cfg) return null;
  if (cfg.systemUserToken) return cfg.systemUserToken;
  if (cfg.acces === "partenaire") return null;
  const tokens = await getAdTokens<MetaTokens>("meta");
  if (!tokens) return null;
  if (tokens.expires_at && tokens.expires_at < Date.now()) return null;
  return tokens.access_token;
}

export interface EtatMetaSysteme {
  compte: string | null;
  campagnes: number | null;
  page: string | null;
  /** La Page envoie ses leads (leadgen) à notre app. */
  abonne: boolean | null;
  erreur?: string;
}

/**
 * État RÉEL de la connexion par jeton système (META_SYSTEM_USER_TOKEN, permanent) :
 * compte publicitaire, nombre de campagnes, Page et abonnement leadgen. null sans jeton système.
 * Lu à l'affichage de /marketing (4 appels Graph courts) ; une erreur n'empêche pas la page.
 */
export async function etatMetaSysteme(): Promise<EtatMetaSysteme | null> {
  // Opératrice seulement (/marketing ne l'appelle que pour elle) : lit les comptes de .env.
  const jeton = process.env.META_SYSTEM_USER_TOKEN;
  if (!jeton) return null;
  const lire = async <T,>(chemin: string, params: Record<string, string>): Promise<T | null> => {
    try {
      const res = await fetch(`${GRAPH}/${chemin}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(6_000), cache: "no-store" });
      return res.ok ? ((await res.json()) as T) : null;
    } catch {
      return null;
    }
  };
  const compteId = (process.env.META_AD_ACCOUNT_ID ?? "").replace(/^act_/, "");
  const pageId = process.env.META_PAGE_ID ?? "";
  const [compte, campagnes, page] = await Promise.all([
    compteId ? lire<{ name?: string }>(`act_${compteId}`, { fields: "name", access_token: jeton }) : null,
    compteId ? lire<{ data?: unknown[] }>(`act_${compteId}/campaigns`, { fields: "id", limit: "200", access_token: jeton }) : null,
    pageId ? lire<{ name?: string; access_token?: string }>(pageId, { fields: "name,access_token", access_token: jeton }) : null,
  ]);
  let abonne: boolean | null = null;
  if (page?.access_token) {
    const apps = await lire<{ data?: { id: string; subscribed_fields?: string[] }[] }>(`${pageId}/subscribed_apps`, { access_token: page.access_token });
    if (apps?.data) abonne = apps.data.some((a) => a.id === process.env.META_APP_ID && (a.subscribed_fields ?? []).includes("leadgen"));
  }
  const etat: EtatMetaSysteme = {
    compte: compte?.name ? `${compte.name} (act_${compteId})` : compteId ? `act_${compteId}` : null,
    campagnes: campagnes?.data ? campagnes.data.length : null,
    page: page?.name ?? (pageId || null),
    abonne,
  };
  if (!compte && !page) etat.erreur = "Meta ne répond pas ou le jeton est refusé.";
  return etat;
}

/** Compte publicitaire Meta de l'organisation courante (« act_… »), ou null. Opératrice : .env puis jeton OAuth. */
export async function compteMetaCourant(): Promise<string | null> {
  const cfg = await integrationDe(await getOrgId(), "meta");
  if (!cfg) return null;
  let id = cfg.adAccountId;
  if (!id && cfg.acces !== "partenaire") id = (await getAdTokens<MetaTokens>("meta"))?.ad_account_id;
  return id ? `act_${id.replace(/^act_/, "")}` : null;
}

/** Page Facebook de l'organisation courante, ou null (opératrice : .env ; autre : SA liaison ACTIVE). */
export async function pageMetaCourante(): Promise<string | null> {
  const cfg = await integrationDe(await getOrgId(), "meta");
  return cfg?.pageId || null;
}

/**
 * État du compte Meta « système » en cache 10 min PAR ORGANISATION (vitesse : 4 appels à Meta, ~0,9 s, à chaque
 * affichage de /marketing). Une réponse en erreur n'est pas gardée. Invalidé par la synchronisation des pubs et par
 * tout changement d'intégration (invaliderCacheOrganisation(org, "meta-systeme")).
 */
export const etatMetaSystemeEnCache = enCacheParOrganisation("meta-systeme", async () => etatMetaSysteme(), {
  revalidate: 600,
  neRienGarderSi: (e) => !e || !!e.erreur,
});

/** Jeton de Page (Lead Ads). Repli sur le jeton utilisateur/System User. */
export async function getMetaPageToken(): Promise<string | null> {
  const cfg = await integrationDe(await getOrgId(), "meta");
  if (cfg?.acces === "partenaire") {
    // Accès partenaire : jeton de SA page dérivé du jeton système (la page doit être attribuée à l'utilisateur système).
    if (!cfg.systemUserToken) return null;
    if (cfg.pageId) {
      try {
        const p = await graphGet<{ access_token?: string }>(cfg.pageId, { fields: "access_token", access_token: cfg.systemUserToken });
        if (p.access_token) return p.access_token;
      } catch (e) {
        journal.warn("[meta] jeton de page (partenaire) indisponible :", (e as Error).message.slice(0, 160));
      }
    }
    return cfg.systemUserToken;
  }
  const tokens = await getAdTokens<MetaTokens>("meta");
  if (tokens?.page_access_token && !(tokens.expires_at && tokens.expires_at < Date.now())) {
    return tokens.page_access_token;
  }
  return getMetaAccessToken();
}

interface PageInfo {
  id: string;
  name: string;
  access_token: string;
}

/** Pages accessibles avec le jeton ; choisit META_PAGE_ID si défini, sinon la première. */
async function detectPage(userToken: string): Promise<PageInfo | null> {
  const r = await graphGet<{ data?: PageInfo[] }>("me/accounts", {
    fields: "id,name,access_token",
    limit: "50",
    access_token: userToken,
  });
  const pages = r.data ?? [];
  if (pages.length === 0) return null;
  const wanted = process.env.META_PAGE_ID;
  return (wanted && pages.find((p) => p.id === wanted)) || pages[0];
}

/** Abonne l'app au champ « leadgen » de la Page (déclenche le webhook). */
export async function subscribeMetaPage(pageId: string, pageToken: string): Promise<void> {
  const res = await fetch(`${GRAPH}/${pageId}/subscribed_apps`, {
    method: "POST",
    body: new URLSearchParams({ subscribed_fields: "leadgen", access_token: pageToken }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Meta subscribed_apps: ${(await res.text()).slice(0, 300)}`);
}

/** Échange le code OAuth contre un jeton longue durée (~60 jours) et le sauvegarde. */
export async function exchangeMetaCode(code: string): Promise<MetaTokens> {
  const short = await graphGet<{ access_token: string }>("oauth/access_token", {
    client_id: process.env.META_APP_ID ?? "",
    client_secret: process.env.META_APP_SECRET ?? "",
    redirect_uri: redirectUri(),
    code,
  });

  const long = await graphGet<{ access_token: string; expires_in?: number }>("oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: process.env.META_APP_ID ?? "",
    client_secret: process.env.META_APP_SECRET ?? "",
    fb_exchange_token: short.access_token,
  });

  // Nom d'utilisateur + premier compte publicitaire accessible.
  let userName: string | undefined;
  let adAccountId = process.env.META_AD_ACCOUNT_ID || undefined;
  try {
    const me = await graphGet<{ name?: string; adaccounts?: { data?: { account_id: string }[] } }>("me", {
      fields: "name,adaccounts{account_id,name}",
      access_token: long.access_token,
    });
    userName = me.name;
    if (!adAccountId && me.adaccounts?.data?.length) {
      adAccountId = me.adaccounts.data[0].account_id;
    }
  } catch {
    // non bloquant — la connexion reste valide sans ces métadonnées
  }

  // Permissions accordées (pour afficher ce qui manque dans /marketing).
  let granted: string[] | undefined;
  try {
    const perms = await graphGet<{ data?: { permission: string; status: string }[] }>("me/permissions", {
      access_token: long.access_token,
    });
    granted = (perms.data ?? []).filter((p) => p.status === "granted").map((p) => p.permission);
  } catch {
    // non bloquant
  }

  // Page Facebook (Lead Ads) + abonnement webhook leadgen.
  let page: PageInfo | null = null;
  let pageSubscribed = false;
  try {
    page = await detectPage(long.access_token);
    if (page) {
      await subscribeMetaPage(page.id, page.access_token);
      pageSubscribed = true;
    }
  } catch (e) {
    journal.error("[meta] page/abonnement leadgen:", (e as Error).message);
  }

  const tokens: MetaTokens = {
    access_token: long.access_token,
    expires_at: long.expires_in ? Date.now() + long.expires_in * 1000 : null,
    ad_account_id: adAccountId,
    user_name: userName,
    page_id: page?.id,
    page_name: page?.name,
    page_access_token: page?.access_token,
    page_subscribed: pageSubscribed,
    granted_scopes: granted,
  };
  await saveAdTokens("meta", tokens);
  return tokens;
}

// ── Lead Ads ──────────────────────────────────────────────────────────────────

export interface MetaLeadgen {
  id: string;
  created_time: string;
  form_id?: string;
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  platform?: string;
  is_organic?: boolean;
  field_data: { name: string; values: string[] }[];
}

/** Récupère les réponses d'un formulaire Lead Ads à partir du leadgen_id du webhook. */
export async function fetchMetaLead(leadgenId: string): Promise<MetaLeadgen> {
  const token = await getMetaPageToken();
  if (!token) throw new Error("Meta non connecté — autorisez le compte dans /marketing (Connexions).");
  return graphGet<MetaLeadgen>(leadgenId, {
    fields: "id,created_time,form_id,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,platform,is_organic,field_data",
    access_token: token,
  });
}

// ── Insights ──────────────────────────────────────────────────────────────────

interface MetaInsightRow {
  campaign_id: string;
  campaign_name?: string;
  adset_id?: string;
  ad_id?: string;
  date_start: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: { action_type: string; value: string }[];
}

/** Lecture Graph paginée (suit paging.next), avec nouveaux essais sur les pannes réseau. */
async function graphTout<T>(chemin: string, params: Record<string, string>, nom: string): Promise<T[]> {
  const out: T[] = [];
  let url: string | null = `${GRAPH}/${chemin}?${new URLSearchParams(params)}`;
  for (let page = 0; url && page < 50; page++) {
    const courant: string = url;
    const body = await reessayer(nom, async () => {
      const res = await fetch(courant, { signal: AbortSignal.timeout(60_000), cache: "no-store" });
      if (!res.ok) throw new Error(`API Meta ${nom} : ${(await res.text()).slice(0, 300)}`);
      return (await res.json()) as { data?: T[]; paging?: { next?: string } };
    });
    out.push(...(body.data ?? []));
    url = body.paging?.next ?? null;
  }
  return out;
}

const cents = (v: string | undefined) => (v ? Number(v) / 100 : null);

interface MetaCampagneStructure {
  id: string;
  name: string;
  status: string;
  effective_status?: string;
  objective?: string;
  daily_budget?: string;
  lifetime_budget?: string;
  start_time?: string;
  stop_time?: string;
  insights?: { data?: { spend?: string }[] };
  adsets?: { data?: { id: string; name: string; status: string; effective_status?: string; optimization_goal?: string; daily_budget?: string; lifetime_budget?: string; start_time?: string; end_time?: string }[] };
  ads?: { data?: { id: string; name: string; status: string; effective_status?: string; adset_id: string; creative?: { thumbnail_url?: string; image_url?: string; title?: string; body?: string } }[] };
}

/**
 * Synchronise les `jours` derniers jours (aujourd'hui inclus) de Meta, en DEUX appels seulement
 * (le compte est au niveau d'accès « development » : très peu d'appels par heure) :
 * 1. insights au niveau pub, par jour → AdInsightDetail, et leur somme par campagne → AdInsight (entonnoir) ;
 * 2. structure en un appel imbriqué (campagnes + ensembles + pubs + dépense depuis le début) → AdEntity.
 * Si Meta refuse le 2e appel (limite atteinte), les chiffres du 1er sont gardés et l'erreur est rapportée.
 */
export async function syncMetaInsights(jours = 30): Promise<{ rows: number; pubs: number; entites: number; structure?: string }> {
  // Interrupteur (.env) : META_INSIGHTS_ENABLED=false coupe toute lecture des statistiques Meta Ads.
  if ((process.env.META_INSIGHTS_ENABLED ?? "").trim().toLowerCase() === "false") {
    throw new Error("Synchro Meta Ads coupée (META_INSIGHTS_ENABLED=false).");
  }
  const tokens = await getAdTokens<MetaTokens>("meta");
  const accessToken = await getMetaAccessToken();
  if (!accessToken) {
    if (tokens?.expires_at && tokens.expires_at < Date.now()) {
      throw new Error("Jeton Meta expiré — reconnectez le compte dans l'onglet Connexions.");
    }
    throw new Error("Meta non connecté — autorisez le compte dans l'onglet Connexions.");
  }
  const act = await compteMetaCourant();
  if (!act) throw new Error("Aucun compte publicitaire Meta détecté (META_AD_ACCOUNT_ID).");
  const { debut, fin } = plageSynchro(jours);

  const lignesPubs = await graphTout<MetaInsightRow>(
    `${act}/insights`,
    {
      access_token: accessToken,
      limit: "500",
      level: "ad",
      fields: "campaign_id,campaign_name,adset_id,ad_id,spend,impressions,clicks,actions",
      time_range: JSON.stringify({ since: debut, until: fin }),
      time_increment: "1",
    },
    "insights pubs",
  );

  // Total par campagne et par jour = somme des pubs (vérifié au cent près contre level=campaign le 2026-11-19).
  const parCampagneJour = new Map<string, { campaignId: string; nom: string; date: string; spend: number; impressions: number; clicks: number; leads: number }>();
  for (const r of lignesPubs) {
    const k = `${r.campaign_id}|${r.date_start}`;
    const c = parCampagneJour.get(k) ?? { campaignId: r.campaign_id, nom: r.campaign_name ?? "", date: r.date_start, spend: 0, impressions: 0, clicks: 0, leads: 0 };
    c.spend += Number(r.spend ?? 0) || 0;
    c.impressions += Number(r.impressions ?? 0);
    c.clicks += Number(r.clicks ?? 0);
    c.leads += leadsMeta(r.actions);
    parCampagneJour.set(k, c);
  }
  // L2A-40 : la plage est remplacée dans une transaction (une journée corrigée ou retirée par Meta disparaît).
  const remplace = await remplacerPlage(
    "META",
    { debut, fin },
    [...parCampagneJour.values()].map((c) => ({
      date: c.date,
      campaignId: c.campaignId,
      campaignName: c.nom,
      spend: c.spend,
      impressions: c.impressions,
      clicks: c.clicks,
      leads: c.leads,
    })),
    lignesPubs
      .filter((r) => r.ad_id)
      .map((r) => ({
        level: "AD" as const,
        date: r.date_start,
        externalId: r.ad_id!,
        campaignId: r.campaign_id,
        adsetId: r.adset_id ?? null,
        spend: Number(r.spend ?? 0) || 0,
        impressions: Number(r.impressions ?? 0),
        clicks: Number(r.clicks ?? 0),
        leads: leadsMeta(r.actions),
      })),
    ["AD"],
  );
  const nbPubs = remplace.details;

  let campagnes: MetaCampagneStructure[];
  try {
    campagnes = await graphTout<MetaCampagneStructure>(
      `${act}/campaigns`,
      {
        access_token: accessToken,
        limit: "100",
        thumbnail_width: "160",
        thumbnail_height: "160",
        fields: [
          "id,name,status,effective_status,objective,daily_budget,lifetime_budget,start_time,stop_time",
          "insights.date_preset(maximum){spend}",
          "adsets.limit(200){id,name,status,effective_status,optimization_goal,daily_budget,lifetime_budget,start_time,end_time}",
          "ads.limit(300){id,name,status,effective_status,adset_id,creative{thumbnail_url,image_url,title,body}}",
        ].join(","),
      },
      "structure",
    );
  } catch (e) {
    journal.warn("[meta] structure non mise à jour :", (e as Error).message.slice(0, 200));
    return { rows: parCampagneJour.size, pubs: nbPubs, entites: 0, structure: (e as Error).message.slice(0, 160) };
  }

  const nbEntites = await enregistrerEntites(
    "META",
    campagnes.flatMap((c) => {
      const ensembles = c.adsets?.data ?? [];
      // Budget « au niveau des ensembles » (pas de budget de campagne) : somme des ensembles actifs.
      const actifs = ensembles.filter((e) => e.status === "ACTIVE");
      const jourEns = actifs.reduce((s, e) => s + (cents(e.daily_budget) ?? 0), 0);
      const totalEns = actifs.reduce((s, e) => s + (cents(e.lifetime_budget) ?? 0), 0);
      return [
        {
          level: "CAMPAIGN" as const,
          externalId: c.id,
          campaignId: c.id,
          name: c.name,
          status: c.status,
          effectiveStatus: c.effective_status ?? null,
          objective: c.objective ?? null,
          dailyBudget: cents(c.daily_budget) ?? (jourEns || null),
          lifetimeBudget: cents(c.lifetime_budget) ?? (totalEns || null),
          startTime: lireDate(c.start_time),
          stopTime: lireDate(c.stop_time),
          spendTotal: Number(c.insights?.data?.[0]?.spend ?? 0) || 0,
        },
        ...ensembles.map((e) => ({
          level: "ADSET" as const,
          externalId: e.id,
          campaignId: c.id,
          name: e.name,
          status: e.status,
          effectiveStatus: e.effective_status ?? null,
          objective: e.optimization_goal ?? null,
          dailyBudget: cents(e.daily_budget),
          lifetimeBudget: cents(e.lifetime_budget),
          startTime: lireDate(e.start_time),
          stopTime: lireDate(e.end_time),
        })),
        ...(c.ads?.data ?? []).map((a) => ({
          level: "AD" as const,
          externalId: a.id,
          campaignId: c.id,
          adsetId: a.adset_id,
          name: a.name,
          status: a.status,
          effectiveStatus: a.effective_status ?? null,
          thumbnailUrl: a.creative?.thumbnail_url ?? null,
          imageUrl: a.creative?.image_url ?? null,
          creative: { titre: a.creative?.title ?? null, texte: a.creative?.body ?? null },
        })),
      ];
    }),
  );
  return { rows: parCampagneJour.size, pubs: nbPubs, entites: nbEntites };
}

const nomsFormulaires = new Map<string, string>();
/** Nom d'un formulaire instantané (absent du lead lui-même) ; null si illisible. Mis en cache pour la vie du serveur. */
export async function nomFormulaireMeta(formId: string | null | undefined): Promise<string | null> {
  if (!formId) return null;
  const connu = nomsFormulaires.get(formId);
  if (connu) return connu;
  try {
    const token = await getMetaPageToken();
    if (!token) return null;
    const f = await graphGet<{ name?: string }>(formId, { fields: "name", access_token: token });
    if (f.name) nomsFormulaires.set(formId, f.name);
    return f.name ?? null;
  } catch (e) {
    journal.warn("[meta] nom du formulaire illisible :", formId, (e as Error).message.slice(0, 160));
    return null;
  }
}
