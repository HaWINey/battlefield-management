import { journal } from "@/lib/journal";
/**
 * Meta Conversions API (CAPI) — envoi serveur des événements Lead / Purchase
 * au jeu de données (Pixel) de l'organisation : META_PIXEL_ID pour l'opératrice, pixel lié (accès partenaire) sinon.
 *
 * Jeton : META_CAPI_TOKEN (généré dans Events Manager → Paramètres →
 * Conversions API → « Générer un jeton d'accès ») sinon le jeton OAuth Meta
 * stocké (nécessite ads_management). Sans pixel ni jeton : no-op silencieux.
 *
 * Les événements Pixel côté site portent le même event_id → Meta déduplique.
 */

import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { createHash } from "node:crypto";
import { envoiBloque } from "@/lib/environnement";
import { getMetaAccessToken } from "@/lib/marketing/meta-ads";
import { prismaOrg } from "@/lib/organisation/db";

import { GRAPH } from "@/lib/marketing/meta-graph";

export interface MetaWebContext {
  event_id?: string;
  fbp?: string;
  fbc?: string;
  url?: string;
  ip?: string;
  user_agent?: string;
}

export interface MetaConversionInput {
  event_name: "Lead" | "Purchase" | "Schedule" | "Contact";
  event_id?: string;
  email?: string | null;
  phone?: string | null;
  /** Identifiant leadgen Meta (lead venu d'un formulaire Lead Ads). */
  meta_lead_id?: string;
  web?: MetaWebContext;
  custom_data?: Record<string, unknown>;
  value?: number;
  currency?: string;
}

function sha256(v: string): string {
  return createHash("sha256").update(v).digest("hex");
}

function normalisePhone(p: string): string {
  const d = p.replace(/\D/g, "");
  return d.length === 10 ? `1${d}` : d;
}

/** Pixel, jeton CAPI et code de test de l'organisation courante (integrationDe), ou null : rien n'est envoyé. */
async function capiCourant(): Promise<{ pixelId: string; capiToken?: string; capiTestCode?: string } | null> {
  const cfg = await integrationDe(await getOrgId(), "meta");
  if (!cfg?.pixelId) return null;
  return { pixelId: cfg.pixelId, capiToken: cfg.capiToken, capiTestCode: cfg.capiTestCode };
}

/**
 * Envoie un événement à Meta. Ne lève jamais : toute erreur est loguée.
 * À appeler avec `void` (fire-and-forget) — n'ajoute aucune latence au flux.
 */
export async function sendMetaConversion(input: MetaConversionInput): Promise<boolean> {
  // Opératrice : pixel et CAPI de .env (inchangé). Autre organisation : SON pixel (liaison ACTIVE, accès partenaire)
  // avec le jeton système de la plateforme ; sans pixel lié, rien n'est envoyé (jamais au pixel de Exemple).
  const capi = await capiCourant();
  if (!capi) return false;
  if (envoiBloque("meta", `événement ${input.event_name}`)) return false;
  try {
    const token = capi.capiToken || (await getMetaAccessToken());
    if (!token) return false;

    const userData: Record<string, unknown> = {};
    const em = (input.email ?? "").trim().toLowerCase();
    if (em) userData.em = [sha256(em)];
    if (input.phone) userData.ph = [sha256(normalisePhone(input.phone))];
    if (input.meta_lead_id) userData.lead_id = input.meta_lead_id;
    if (input.web?.fbp) userData.fbp = input.web.fbp;
    if (input.web?.fbc) userData.fbc = input.web.fbc;
    if (input.web?.ip) userData.client_ip_address = input.web.ip;
    if (input.web?.user_agent) userData.client_user_agent = input.web.user_agent;
    userData.country = [sha256("ca")];

    // Lead Ads (lead_id) → system_generated ; formulaire du site → website ; CRM → other.
    const actionSource = input.meta_lead_id ? "system_generated" : input.web?.fbp || input.web?.url ? "website" : "other";

    const customData: Record<string, unknown> = { ...(input.custom_data ?? {}) };
    if (input.value != null) {
      customData.value = Math.round(input.value * 100) / 100;
      customData.currency = input.currency ?? "CAD";
    }
    for (const k of Object.keys(customData)) if (customData[k] === undefined) delete customData[k];

    const event: Record<string, unknown> = {
      event_name: input.event_name,
      event_time: Math.floor(Date.now() / 1000),
      action_source: actionSource,
      user_data: userData,
      custom_data: customData,
    };
    if (input.event_id) event.event_id = input.event_id;
    if (input.web?.url) event.event_source_url = input.web.url;

    const body = new URLSearchParams({
      data: JSON.stringify([event]),
      access_token: token,
    });
    if (capi.capiTestCode) body.set("test_event_code", capi.capiTestCode);

    const res = await fetch(`${GRAPH}/${capi.pixelId}/events`, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      journal.error("[meta-capi]", input.event_name, res.status, (await res.text()).slice(0, 300));
      return false;
    }
    return true;
  } catch (e) {
    journal.error("[meta-capi]", input.event_name, (e as Error).message);
    return false;
  }
}

/**
 * Signale à Meta qu'un lead est devenu client (soumission signée / étape GAGNÉ)
 * avec la valeur du contrat → événement Purchase. Idempotent par event_id.
 * Charge les coordonnées du lead pour l'appariement (courriel, téléphone, lead_id Meta).
 */
export async function signalerClientGagne(opts: {
  leadId: string;
  /** Valeur TTC du contrat ; si absente, somme des soumissions acceptées puis valeurEstimee. */
  value?: number | null;
  /** Clé d'idempotence (ex. quote id) ; défaut = leadId. */
  eventKey?: string;
}): Promise<boolean> {
  if (!(await capiCourant())) return false;
  try {
    const { prisma } = await import("@/lib/prisma");
    const lead = await (await prismaOrg()).db.lead.findUnique({
      where: { id: opts.leadId },
      select: {
        phone: true,
        valeurEstimee: true,
        qualificationData: true,
        contacts: { select: { email: true, telephone: true }, orderBy: { ordre: "asc" }, take: 1 },
        quotes: { where: { status: "ACCEPTE" }, select: { total: true } },
      },
    });
    if (!lead) return false;
    const q = (lead.qualificationData ?? {}) as Record<string, unknown>;
    // Loi 25 : Purchase seulement pour un lead Meta Lead Ads ou un visiteur du site
    // qui avait accepté les témoins (meta_partage_ok posé à la création du lead).
    const metaLeadgenId = typeof q.meta_leadgen_id === "string" ? q.meta_leadgen_id : undefined;
    if (!metaLeadgenId && q.meta_partage_ok !== true) return false;
    const email = lead.contacts[0]?.email ?? (typeof q.courriel === "string" ? q.courriel : null);
    const phone = lead.phone ?? lead.contacts[0]?.telephone ?? null;
    let value = opts.value ?? null;
    if (value == null && lead.quotes.length) value = lead.quotes.reduce((s, x) => s + Number(x.total), 0);
    if (value == null && lead.valeurEstimee != null) value = Number(lead.valeurEstimee);
    return sendMetaConversion({
      event_name: "Purchase",
      event_id: `purchase-${opts.eventKey ?? opts.leadId}`,
      email,
      phone,
      meta_lead_id: metaLeadgenId,
      value: value ?? undefined,
      currency: "CAD",
      custom_data: { content_name: typeof q.type_projet === "string" ? q.type_projet : undefined },
    });
  } catch (e) {
    journal.error("[meta-capi] Purchase", (e as Error).message);
    return false;
  }
}
