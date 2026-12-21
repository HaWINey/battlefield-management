/**
 * Google Ads — lecture seule.
 * OAuth via googleapis (mêmes identifiants que Gmail par défaut) + requête
 * searchStream REST sur les métriques de campagnes. Nécessite
 * GOOGLE_ADS_CUSTOMER_ID (+ GOOGLE_ADS_LOGIN_CUSTOMER_ID = MCC) dans .env pour l'opératrice ; une autre entreprise
 * = son compte lié sous le MCC (accès partenaire, lot I4), par integrationDe — jamais process.env directement.
 * Jeton développeur facultatif : Google l'a abandonné le 2026-09-09 (niveau
 * d'accès porté par le projet Google Cloud du client OAuth).
 */

import { google } from "googleapis";
import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { reglagesDe } from "@/lib/reglages";
import { getAdTokens, saveAdTokens, type GoogleAdsTokens } from "@/lib/marketing/tokens";
import { enregistrerEntites, lireDate, plageSynchro, reessayer, remplacerPlage } from "@/lib/marketing/synchro-pub";
import { urlApp } from "@/lib/config/url-app";

const redirectUri = () => `${urlApp()}/api/auth/google-ads/callback`;

function clientId(): string | undefined {
  return process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
}
function clientSecret(): string | undefined {
  return process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
}

export function googleAdsConfigured(): boolean {
  return Boolean(clientId() && clientSecret() && process.env.GOOGLE_ADS_CUSTOMER_ID);
}

export function getGoogleAdsOAuthClient() {
  return new google.auth.OAuth2(clientId(), clientSecret(), redirectUri());
}

export function buildGoogleAdsAuthUrl(state: string): string {
  return getGoogleAdsOAuthClient().generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["https://www.googleapis.com/auth/adwords", "email"],
    state,
  });
}

export async function exchangeGoogleAdsCode(code: string): Promise<GoogleAdsTokens> {
  const auth = getGoogleAdsOAuthClient();
  const { tokens } = await auth.getToken(code);
  if (!tokens.access_token || !tokens.refresh_token) {
    throw new Error("Google Ads OAuth: jeton incomplet (refresh_token manquant).");
  }
  let email: string | undefined;
  try {
    auth.setCredentials(tokens);
    const info = await google.oauth2({ version: "v2", auth }).userinfo.get();
    email = info.data.email ?? undefined;
  } catch {
    // non bloquant
  }
  const saved: GoogleAdsTokens = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expiry_date: tokens.expiry_date ?? Date.now() + 3600_000,
    customer_id: process.env.GOOGLE_ADS_CUSTOMER_ID,
    email,
  };
  await saveAdTokens("googleads", saved);
  return saved;
}

/** Accès à l'API pour l'organisation courante : jeton, compte lu, MCC, jeton développeur. */
export interface AccesGoogleAds {
  token: string;
  customerId: string;
  loginCustomerId?: string;
  developerToken?: string;
}

const sansTirets = (v: string | undefined) => (v ?? "").replace(/-/g, "");

/** Rafraîchit un jeton d'accès à partir d'un refresh token (client OAuth de la plateforme). */
async function rafraichir(refreshToken: string): Promise<{ access_token: string; expiry_date?: number | null }> {
  const auth = getGoogleAdsOAuthClient();
  auth.setCredentials({ refresh_token: refreshToken });
  const { credentials } = await auth.refreshAccessToken();
  if (!credentials.access_token) throw new Error("Google Ads: rafraîchissement du jeton impossible.");
  return { access_token: credentials.access_token, expiry_date: credentials.expiry_date };
}

/**
 * Jeton d'accès de la PLATEFORME (jeton OAuth de l'opératrice, AppSetting d'org_principale) : il lit le MCC et donc tout
 * compte lié dessous. Accès partenaire (lot I4) et console seulement ; jamais renvoyé à une entreprise.
 * Rien n'est réécrit dans les réglages de Exemple (le jeton rafraîchi sert à cet appel seulement).
 */
export async function jetonGooglePlateforme(): Promise<string> {
  const brut = await reglagesDe(ORG_OPERATEUR_ID).lire("marketing:googleads:tokens");
  let stored: GoogleAdsTokens | null = null;
  try {
    stored = brut ? (JSON.parse(brut) as GoogleAdsTokens) : null;
  } catch {
    stored = null;
  }
  if (!stored?.refresh_token) throw new Error("Google Ads de la plateforme non connecté (jeton OAuth de l'opératrice absent).");
  return (await rafraichir(stored.refresh_token)).access_token;
}

/**
 * Accès Google Ads de l'organisation COURANTE, par integrationDe (jamais process.env directement) :
 *  - opératrice (Exemple) : son jeton OAuth et son compte, comme avant ;
 *  - autre organisation : compte de SA liaison ACTIVE sous le MCC, lu avec le jeton de la plateforme ;
 *  - sinon : erreur, rien n'est lu.
 */
export async function accesGoogleAds(): Promise<AccesGoogleAds> {
  const cfg = await integrationDe(await getOrgId(), "google_ads");
  if (!cfg) throw new Error("Google Ads non lié pour cette entreprise.");
  if (cfg.acces === "partenaire") {
    if (!cfg.customerId) throw new Error("Google Ads non lié pour cette entreprise.");
    return { token: await jetonGooglePlateforme(), customerId: sansTirets(cfg.customerId), loginCustomerId: cfg.loginCustomerId, developerToken: cfg.developerToken };
  }
  const stored = await getAdTokens<GoogleAdsTokens>("googleads");
  if (!stored) throw new Error("Google Ads non connecté — autorisez le compte dans l'onglet Connexions.");
  const customerId = sansTirets(stored.customer_id || cfg.customerId);
  if (!customerId) throw new Error("GOOGLE_ADS_CUSTOMER_ID manquant dans .env.");
  const r = await rafraichir(stored.refresh_token);
  await saveAdTokens("googleads", { ...stored, access_token: r.access_token, expiry_date: r.expiry_date ?? Date.now() + 3600_000 });
  return { token: r.access_token, customerId, loginCustomerId: cfg.loginCustomerId, developerToken: cfg.developerToken };
}

/** Accès de la PLATEFORME pour la console : jeton de la plateforme, MCC en login-customer-id. */
export async function accesGooglePlateforme(): Promise<AccesGoogleAds> {
  const mcc = sansTirets(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  if (!mcc) throw new Error("MCC de la plateforme non défini (GOOGLE_ADS_LOGIN_CUSTOMER_ID).");
  return { token: await jetonGooglePlateforme(), customerId: mcc, loginCustomerId: mcc, developerToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN || undefined };
}

interface GoogleAdsRow {
  campaign?: { id?: string; name?: string; status?: string; primaryStatus?: string; advertisingChannelType?: string; startDateTime?: string; endDateTime?: string };
  campaignBudget?: { amountMicros?: string; totalAmountMicros?: string };
  adGroup?: { id?: string; name?: string; status?: string; primaryStatus?: string };
  assetGroup?: { id?: string; name?: string; status?: string; primaryStatus?: string };
  adGroupAd?: {
    status?: string;
    primaryStatus?: string;
    ad?: { id?: string; name?: string; type?: string; finalUrls?: string[]; responsiveSearchAd?: { headlines?: { text?: string }[]; descriptions?: { text?: string }[] } };
  };
  metrics?: { costMicros?: string; impressions?: string; clicks?: string; conversions?: number };
  segments?: { date?: string };
}

const versionsApi = () =>
  (process.env.GOOGLE_ADS_API_VERSION || "v26,v25,v24,v23,v22,v21").split(",").map((v) => v.trim()).filter(Boolean);

const entetes = (a: AccesGoogleAds) => ({
  Authorization: `Bearer ${a.token}`,
  ...(a.developerToken ? { "developer-token": a.developerToken } : {}),
  "Content-Type": "application/json",
  ...(a.loginCustomerId ? { "login-customer-id": sansTirets(a.loginCustomerId) } : {}),
});

/** POST vers l'API (versions de la plus récente à la plus ancienne : elles sont retirées après ~1 an). */
async function posterApi(a: AccesGoogleAds, chemin: string, corps: unknown, nom: string): Promise<unknown> {
  let res: Response | undefined;
  for (const v of versionsApi()) {
    res = await fetch(`https://googleads.googleapis.com/${v}/customers/${chemin}`, {
      method: "POST",
      headers: entetes(a),
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status !== 404) break;
  }
  if (!res) throw new Error("API Google Ads : aucune version d'API configurée.");
  if (!res.ok) throw new Error(`API Google Ads (${nom}) : ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

/** Requête GAQL (searchStream) sur `customerId` (par défaut, le compte de l'accès). */
export async function gaql<T = GoogleAdsRow>(a: AccesGoogleAds, query: string, nom: string, customerId: string = a.customerId): Promise<T[]> {
  return reessayer(`Google ${nom}`, async () => {
    const chunks = (await posterApi(a, `${sansTirets(customerId)}/googleAds:searchStream`, { query }, nom)) as { results?: T[] }[];
    return chunks.flatMap((c) => c.results ?? []);
  });
}

/** Opération d'écriture (mutate) sur un service de `customerId` — invitations du MCC (lot I4) seulement. */
export async function mutateGoogle(a: AccesGoogleAds, customerId: string, service: string, corps: unknown, nom: string): Promise<unknown> {
  return posterApi(a, `${sansTirets(customerId)}/${service}:mutate`, corps, nom);
}

const micros = (v: string | undefined) => (v ? Number(v) / 1_000_000 : null);
const metriques = (r: GoogleAdsRow) => ({
  spend: Number(r.metrics?.costMicros ?? 0) / 1_000_000,
  impressions: Number(r.metrics?.impressions ?? 0),
  clicks: Number(r.metrics?.clicks ?? 0),
  leads: Math.round(Number(r.metrics?.conversions ?? 0)),
});

/**
 * Synchronise les `jours` derniers jours (aujourd'hui inclus) de Google Ads :
 * total par campagne → AdInsight ; par annonce (ou groupe d'éléments Performance Max) → AdInsightDetail ;
 * structure (campagnes, groupes d'annonces / d'éléments, annonces) → AdEntity.
 */
export async function syncGoogleInsights(jours = 30): Promise<{ rows: number; pubs: number; entites: number }> {
  const acces = await accesGoogleAds();
  const { debut, fin } = plageSynchro(jours);
  const periode = `segments.date BETWEEN '${debut}' AND '${fin}'`;
  const q = (query: string, nom: string) => gaql(acces, query, nom);

  const [rows, lignesPubs, lignesGroupesElements, campagnes, groupes, groupesElements, annonces] = await Promise.all([
    q(`SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions
       FROM campaign WHERE ${periode}`, "campagnes / jour"),
    q(`SELECT ad_group_ad.ad.id, ad_group.id, campaign.id, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions
       FROM ad_group_ad WHERE ${periode}`, "annonces / jour"),
    q(`SELECT asset_group.id, campaign.id, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions
       FROM asset_group WHERE ${periode}`, "groupes d'éléments / jour"),
    q(`SELECT campaign.id, campaign.name, campaign.status, campaign.primary_status, campaign.advertising_channel_type,
              campaign.start_date_time, campaign.end_date_time, campaign_budget.amount_micros, campaign_budget.total_amount_micros, metrics.cost_micros
       FROM campaign WHERE campaign.status != 'REMOVED'`, "campagnes"),
    q(`SELECT ad_group.id, ad_group.name, ad_group.status, ad_group.primary_status, campaign.id
       FROM ad_group WHERE ad_group.status != 'REMOVED'`, "groupes d'annonces"),
    q(`SELECT asset_group.id, asset_group.name, asset_group.status, asset_group.primary_status, campaign.id
       FROM asset_group WHERE asset_group.status != 'REMOVED'`, "groupes d'éléments"),
    q(`SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.type, ad_group_ad.ad.final_urls,
              ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions,
              ad_group_ad.status, ad_group_ad.primary_status, ad_group.id, campaign.id
       FROM ad_group_ad WHERE ad_group_ad.status != 'REMOVED'`, "annonces"),
  ]);

  // L2A-40 : la plage est remplacée dans une transaction (une journée corrigée par Google disparaît ou change).
  const remplace = await remplacerPlage(
    "GOOGLE",
    { debut, fin },
    rows
      .filter((r) => r.campaign?.id && r.segments?.date)
      .map((r) => ({ date: r.segments!.date!, campaignId: r.campaign!.id!, campaignName: r.campaign!.name ?? "", ...metriques(r) })),
    [
      ...lignesPubs
        .filter((r) => r.adGroupAd?.ad?.id && r.campaign?.id && r.segments?.date)
        .map((r) => ({ level: "AD" as const, date: r.segments!.date!, externalId: r.adGroupAd!.ad!.id!, campaignId: r.campaign!.id!, adsetId: r.adGroup?.id ?? null, ...metriques(r) })),
      ...lignesGroupesElements
        .filter((r) => r.assetGroup?.id && r.campaign?.id && r.segments?.date)
        .map((r) => ({ level: "ADSET" as const, date: r.segments!.date!, externalId: r.assetGroup!.id!, campaignId: r.campaign!.id!, ...metriques(r) })),
    ],
    ["AD", "ADSET"],
  );
  const nbPubs = remplace.details;

  const titres = (r: GoogleAdsRow) => (r.adGroupAd?.ad?.responsiveSearchAd?.headlines ?? []).map((h) => h.text ?? "").filter(Boolean);
  const nbEntites = await enregistrerEntites("GOOGLE", [
    ...campagnes
      .filter((r) => r.campaign?.id)
      .map((r) => ({
        level: "CAMPAIGN" as const,
        externalId: r.campaign!.id!,
        campaignId: r.campaign!.id!,
        name: r.campaign!.name ?? "",
        status: r.campaign!.status ?? "",
        effectiveStatus: r.campaign!.primaryStatus ?? null,
        objective: r.campaign!.advertisingChannelType ?? null,
        dailyBudget: micros(r.campaignBudget?.amountMicros),
        lifetimeBudget: micros(r.campaignBudget?.totalAmountMicros),
        startTime: lireDate(r.campaign!.startDateTime),
        stopTime: lireDate(r.campaign!.endDateTime),
        spendTotal: micros(r.metrics?.costMicros) ?? 0,
      })),
    ...groupes
      .filter((r) => r.adGroup?.id && r.campaign?.id)
      .map((r) => ({ level: "ADSET" as const, externalId: r.adGroup!.id!, campaignId: r.campaign!.id!, name: r.adGroup!.name ?? "", status: r.adGroup!.status ?? "", effectiveStatus: r.adGroup!.primaryStatus ?? null })),
    ...groupesElements
      .filter((r) => r.assetGroup?.id && r.campaign?.id)
      .map((r) => ({ level: "ADSET" as const, externalId: r.assetGroup!.id!, campaignId: r.campaign!.id!, name: r.assetGroup!.name ?? "", status: r.assetGroup!.status ?? "", effectiveStatus: r.assetGroup!.primaryStatus ?? null, objective: "ASSET_GROUP" })),
    ...annonces
      .filter((r) => r.adGroupAd?.ad?.id && r.campaign?.id)
      .map((r) => {
        const t = titres(r);
        return {
          level: "AD" as const,
          externalId: r.adGroupAd!.ad!.id!,
          campaignId: r.campaign!.id!,
          adsetId: r.adGroup?.id ?? null,
          name: r.adGroupAd!.ad!.name || t.slice(0, 2).join(" · ") || `Annonce ${r.adGroupAd!.ad!.id}`,
          status: r.adGroupAd!.status ?? "",
          effectiveStatus: r.adGroupAd!.primaryStatus ?? null,
          objective: r.adGroupAd!.ad!.type ?? null,
          creative: {
            titres: t,
            descriptions: (r.adGroupAd!.ad!.responsiveSearchAd?.descriptions ?? []).map((d) => d.text ?? "").filter(Boolean),
            lienFinal: r.adGroupAd!.ad!.finalUrls?.[0] ?? null,
          },
        };
      }),
  ]);
  return { rows: rows.length, pubs: nbPubs, entites: nbEntites };
}
