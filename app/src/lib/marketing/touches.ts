/**
 * Touches d'un lead (L2A-37) : chaque arrivée d'une même personne (formulaire du site, Lead Ads, texto d'un inconnu,
 * réservation en ligne, porte-à-porte, achat SoumissionRénovation…) laisse une ligne LeadTouche. Une personne venue du
 * site il y a 45 jours puis d'une pub Meta hier compte pour cette pub ; une fusion de leads garde l'origine (la clé
 * étrangère vers Lead fait suivre les touches, lib/doublons/fusion.ts).
 *
 * Attribution : « dernier contact » par défaut (la dernière touche de la période), « premier contact » en option
 * (la première touche du lead, comptée si elle tombe dans la période). Décision Q6 de l'admin en attente : défaut prudent
 * = dernier contact, comme prévu au plan.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";

export interface ToucheEntree {
  leadId: string;
  /** Valeur de LeadSource (WEB, PUBLICITE, TELEPHONE, SOUMISSION_RENOVATION, PORTE_A_PORTE, VISUALISEUR_IA…) ou libellé court. */
  source: string;
  /** Précision libre : « formulaire site », « meta_lead_ads », « SMS », « réservation en ligne »… */
  canal?: string | null;
  date?: Date;
  metaAdId?: string | null;
  metaCampaignId?: string | null;
  gclid?: string | null;
  utm?: Record<string, string> | null;
  siteVueId?: string | null;
}

/**
 * Enregistre une touche. Au mieux : ne lève jamais (l'arrivée d'un lead ne doit pas échouer pour une statistique).
 * `organisation` : à donner quand l'appelant travaille avec une organisation explicite (porte-à-porte) ; sinon
 * l'organisation active.
 */
export async function enregistrerTouche(t: ToucheEntree, organisation?: string): Promise<void> {
  try {
    if (!t.leadId || !t.source) return;
    const { db, orgId } = organisation
      ? { db: prismaPourOrg((await import("@/lib/prisma")).prisma, organisation), orgId: organisation }
      : await prismaOrg();
    await db.leadTouche.create({
      data: {
        organizationId: orgId,
        leadId: t.leadId,
        date: t.date ?? new Date(),
        source: t.source.slice(0, 60),
        canal: t.canal?.slice(0, 80) ?? null,
        metaAdId: t.metaAdId ?? null,
        metaCampaignId: t.metaCampaignId ?? null,
        gclid: t.gclid ?? null,
        utm: t.utm && Object.keys(t.utm).length ? (t.utm as Prisma.InputJsonObject) : undefined,
        siteVueId: t.siteVueId ?? null,
      },
    });
  } catch (e) {
    journal.warn("[touches] touche non enregistrée", (e as Error).message);
  }
}

/** Paramètres d'attribution d'un objet libre (extra du formulaire) : utm_* et gclid. Code pur. */
export function attributionDepuis(extra: unknown): { gclid: string | null; utm: Record<string, string> | null } {
  const src = extra && typeof extra === "object" && !Array.isArray(extra) ? (extra as Record<string, unknown>) : {};
  const a = src.attribution && typeof src.attribution === "object" && !Array.isArray(src.attribution) ? (src.attribution as Record<string, unknown>) : src;
  const utm: Record<string, string> = {};
  for (const [k, v] of Object.entries(a)) if (k.startsWith("utm_") && typeof v === "string" && v) utm[k] = v.slice(0, 200);
  const gclid = typeof a.gclid === "string" && a.gclid ? a.gclid.slice(0, 200) : null;
  return { gclid, utm: Object.keys(utm).length ? utm : null };
}

export type ModeAttribution = "dernier" | "premier";

export interface ToucheLue {
  leadId: string;
  date: Date;
  source: string;
  canal: string | null;
  metaAdId: string | null;
  metaCampaignId: string | null;
  gclid: string | null;
}

/**
 * Touche retenue pour chaque lead (code pur). `touches` : toutes les touches connues des leads concernés.
 * - dernier : la plus récente DANS [debut, fin[ ;
 * - premier : la toute première du lead, gardée seulement si elle tombe dans [debut, fin[.
 */
export function attribuer(touches: ToucheLue[], debut: Date, fin: Date, mode: ModeAttribution = "dernier"): Map<string, ToucheLue> {
  const dans = (d: Date) => d >= debut && d < fin;
  const r = new Map<string, ToucheLue>();
  if (mode === "premier") {
    const premieres = new Map<string, ToucheLue>();
    for (const t of touches) {
      const p = premieres.get(t.leadId);
      if (!p || t.date < p.date) premieres.set(t.leadId, t);
    }
    for (const [id, t] of premieres) if (dans(t.date)) r.set(id, t);
    return r;
  }
  for (const t of touches) {
    if (!dans(t.date)) continue;
    const p = r.get(t.leadId);
    if (!p || t.date > p.date) r.set(t.leadId, t);
  }
  return r;
}

const SELECT_TOUCHE = { leadId: true, date: true, source: true, canal: true, metaAdId: true, metaCampaignId: true, gclid: true } as const;

/** Leads attribués à la période [debut, fin[ par leurs touches (organisation du client `db`). */
export async function touchesAttribuees(db: PrismaClient, debut: Date, fin: Date, mode: ModeAttribution = "dernier"): Promise<Map<string, ToucheLue>> {
  if (mode === "dernier") {
    const t = await db.leadTouche.findMany({ where: { date: { gte: debut, lt: fin } }, select: SELECT_TOUCHE });
    return attribuer(t, debut, fin, "dernier");
  }
  const ids = await db.leadTouche.findMany({ where: { date: { gte: debut, lt: fin } }, select: { leadId: true }, distinct: ["leadId"] });
  if (!ids.length) return new Map();
  const t = await db.leadTouche.findMany({ where: { leadId: { in: ids.map((i) => i.leadId) } }, select: SELECT_TOUCHE });
  return attribuer(t, debut, fin, "premier");
}

/** Historique des contacts d'un lead (MCP marketing.touchesLead, fiche). */
export async function touchesDuLead(leadId: string) {
  const { db } = await prismaOrg();
  return db.leadTouche.findMany({
    where: { leadId },
    orderBy: { date: "asc" },
    select: { date: true, source: true, canal: true, metaAdId: true, metaCampaignId: true, gclid: true, utm: true, siteVueId: true },
  });
}
