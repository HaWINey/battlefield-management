/**
 * Enregistrement commun de la synchro pub (Meta + Google) : structure (AdEntity) et
 * métriques par jour au niveau pub / ensemble (AdInsightDetail). Le total par campagne
 * reste dans AdInsight (entonnoir), écrit par meta-ads.ts / google-ads.ts.
 */
import type { AdLevel, AdPlatform, Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";

const JOUR_MS = 86_400_000;

/** Période de synchro : `jours` jours jusqu'à AUJOURD'HUI inclus (la journée en cours se complète au passage suivant). */
export function plageSynchro(jours: number, maintenant: Date = new Date()): { debut: string; fin: string } {
  const n = Math.min(Math.max(Math.round(jours) || 30, 1), 400);
  const fin = maintenant.toISOString().slice(0, 10);
  const debut = new Date(maintenant.getTime() - (n - 1) * JOUR_MS).toISOString().slice(0, 10);
  return { debut, fin };
}

/**
 * Réessaie une lecture réseau qui échoue en route (« fetch failed », délai dépassé) : 3 essais, 2 s puis 6 s.
 * Les réponses d'erreur de l'API (4xx/5xx déjà lues) ne sont pas réessayées : la fonction doit lever
 * une erreur dont le message commence par « API » pour les signaler.
 */
export async function reessayer<T>(nom: string, fn: () => Promise<T>, attentes: number[] = [2_000, 6_000]): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = (e as Error).message ?? "";
      if (i >= attentes.length || msg.startsWith("API")) throw e;
      journal.warn(`[pub] ${nom} : essai ${i + 1} raté (${msg.slice(0, 80)}), nouvel essai`);
      await new Promise((r) => setTimeout(r, attentes[i]));
    }
  }
}

export interface EntitePub {
  level: AdLevel;
  externalId: string;
  campaignId: string;
  adsetId?: string | null;
  name: string;
  status: string;
  effectiveStatus?: string | null;
  objective?: string | null;
  dailyBudget?: number | null;
  lifetimeBudget?: number | null;
  startTime?: Date | null;
  stopTime?: Date | null;
  spendTotal?: number | null;
  thumbnailUrl?: string | null;
  imageUrl?: string | null;
  creative?: Prisma.InputJsonValue | null;
}

export async function enregistrerEntites(platform: AdPlatform, entites: EntitePub[]): Promise<number> {
  const { db, orgId } = await prismaOrg();
  for (const e of entites) {
    const champs = {
      campaignId: e.campaignId,
      adsetId: e.adsetId ?? null,
      name: e.name,
      status: e.status,
      effectiveStatus: e.effectiveStatus ?? null,
      objective: e.objective ?? null,
      dailyBudget: e.dailyBudget ?? null,
      lifetimeBudget: e.lifetimeBudget ?? null,
      startTime: e.startTime ?? null,
      stopTime: e.stopTime ?? null,
      spendTotal: e.spendTotal ?? null,
      thumbnailUrl: e.thumbnailUrl ?? null,
      imageUrl: e.imageUrl ?? null,
      creative: e.creative ?? undefined,
    };
    await db.adEntity.upsert({
      where: { organizationId_platform_level_externalId: { organizationId: orgId, platform, level: e.level, externalId: e.externalId } },
      update: champs,
      create: { organizationId: orgId, platform, level: e.level, externalId: e.externalId, ...champs },
    });
  }
  return entites.length;
}

export interface DetailPub {
  level: AdLevel;
  date: string; // AAAA-MM-JJ
  externalId: string;
  campaignId: string;
  adsetId?: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  leads: number;
}

export async function enregistrerDetails(platform: AdPlatform, lignes: DetailPub[]): Promise<number> {
  const { db, orgId } = await prismaOrg();
  const syncedAt = new Date();
  for (const l of lignes) {
    const date = new Date(`${l.date}T00:00:00.000Z`);
    const champs = {
      campaignId: l.campaignId,
      adsetId: l.adsetId ?? null,
      spend: l.spend.toFixed(2),
      impressions: l.impressions,
      clicks: l.clicks,
      leads: l.leads,
      syncedAt,
    };
    await db.adInsightDetail.upsert({
      where: { organizationId_platform_level_date_externalId: { organizationId: orgId, platform, level: l.level, date, externalId: l.externalId } },
      update: champs,
      create: { organizationId: orgId, platform, level: l.level, date, externalId: l.externalId, ...champs },
    });
  }
  return lignes.length;
}

/** Total d'une campagne pour un jour (AdInsight, entonnoir). */
export interface InsightCampagne {
  date: string; // AAAA-MM-JJ
  campaignId: string;
  campaignName: string;
  spend: number;
  impressions: number;
  clicks: number;
  leads: number;
}

/** Sous-ensemble du client Prisma (ou d'une transaction) utilisé par remplacerDansTx : un faux suffit pour les tests. */
export interface TxInsights {
  adInsight: {
    deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>;
    createMany(args: { data: Record<string, unknown>[] }): Promise<{ count: number }>;
  };
  adInsightDetail: {
    deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>;
    createMany(args: { data: Record<string, unknown>[] }): Promise<{ count: number }>;
  };
}

const jourUtc = (d: string) => new Date(`${d}T00:00:00.000Z`);

/**
 * L2A-40 : la plage synchronisée est REMPLACÉE (et non plus seulement complétée par des upserts) : une journée que la
 * plateforme ne renvoie plus (remboursement, correction, pub supprimée) disparaît de la base au lieu de garder son
 * ancien chiffre. Supprime les lignes de la plateforme sur [debut, fin] (détail : seulement les niveaux que cette
 * synchro écrit), puis réécrit ce que la plateforme a renvoyé. `tx` = transaction enveloppée (organisation injectée).
 */
export async function remplacerDansTx(
  tx: TxInsights,
  orgId: string,
  platform: AdPlatform,
  plage: { debut: string; fin: string },
  campagnes: InsightCampagne[],
  details: DetailPub[],
  niveaux: AdLevel[],
): Promise<{ campagnes: number; details: number; supprimees: number }> {
  const date = { gte: jourUtc(plage.debut), lte: jourUtc(plage.fin) };
  const s1 = await tx.adInsight.deleteMany({ where: { platform, date } });
  const s2 = await tx.adInsightDetail.deleteMany({ where: { platform, date, level: { in: niveaux } } });
  const syncedAt = new Date();
  // Doublons possibles dans une réponse paginée : la dernière ligne d'une clé l'emporte (comme l'upsert d'avant).
  const parCle = new Map<string, InsightCampagne>();
  for (const c of campagnes) if (c.date >= plage.debut && c.date <= plage.fin) parCle.set(`${c.date}|${c.campaignId}`, c);
  const parCleDetail = new Map<string, DetailPub>();
  for (const l of details) if (niveaux.includes(l.level) && l.date >= plage.debut && l.date <= plage.fin) parCleDetail.set(`${l.level}|${l.date}|${l.externalId}`, l);
  if (parCle.size) {
    await tx.adInsight.createMany({
      data: [...parCle.values()].map((c) => ({
        organizationId: orgId,
        platform,
        date: jourUtc(c.date),
        campaignId: c.campaignId,
        campaignName: c.campaignName,
        spend: c.spend.toFixed(2),
        impressions: c.impressions,
        clicks: c.clicks,
        leads: c.leads,
        syncedAt,
      })),
    });
  }
  if (parCleDetail.size) {
    await tx.adInsightDetail.createMany({
      data: [...parCleDetail.values()].map((l) => ({
        organizationId: orgId,
        platform,
        level: l.level,
        date: jourUtc(l.date),
        externalId: l.externalId,
        campaignId: l.campaignId,
        adsetId: l.adsetId ?? null,
        spend: l.spend.toFixed(2),
        impressions: l.impressions,
        clicks: l.clicks,
        leads: l.leads,
        syncedAt,
      })),
    });
  }
  return { campagnes: parCle.size, details: parCleDetail.size, supprimees: s1.count + s2.count };
}

/** remplacerDansTx dans UNE transaction de l'organisation active (rien n'est effacé si l'écriture échoue). */
export async function remplacerPlage(
  platform: AdPlatform,
  plage: { debut: string; fin: string },
  campagnes: InsightCampagne[],
  details: DetailPub[],
  niveaux: AdLevel[],
): Promise<{ campagnes: number; details: number; supprimees: number }> {
  // Réponse entièrement vide (mauvais compte, panne muette) : rien n'est effacé, par prudence.
  if (!campagnes.length && !details.length) return { campagnes: 0, details: 0, supprimees: 0 };
  const { db, orgId } = await prismaOrg();
  return db.$transaction((tx) => remplacerDansTx(tx as unknown as TxInsights, orgId, platform, plage, campagnes, details, niveaux), {
    maxWait: 10_000,
    timeout: 120_000,
  });
}

/** Date Meta (« 2026-11-06T12:12:38-0800 ») ou Google (« 2026-11-01 22:51:52 ») → Date ; null si absente ou illisible. */
export function lireDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const iso = v.includes("T") ? v.replace(/([+-]\d{2})(\d{2})$/, "$1:$2") : `${v.replace(" ", "T")}${v.length > 10 ? "" : "T00:00:00"}`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}
