import { ignorerErreur } from "@/lib/journal";
/**
 * Orchestration du scraping de leads d'entreprises. Handler partagé des deux
 * workers (/api/worker/jobs et /api/worker/poll) pour deux types de jobs :
 *  - SCRAPE_LEADS  : exécute une source (RBQ) et injecte via upsert cascade;
 *  - ENRICH_LEADS  : enrichit un lot de leads NEW puis se replanifie s'il en reste.
 * Même patron que les campagnes : « reporte » = job replanifié (ne pas clore).
 */

import { Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { fetchRbqLeads, type RbqOptions } from "@/lib/scrapers/rbq";
import type { ScrapeProgress } from "@/lib/scrapers/types";
import { upsertLeadEntreprise } from "@/lib/scrapers/upsert";
import { enrichirLotLeads, enrichirLotSitesWeb } from "@/lib/lead-entreprise-ai";

export type IssueScrape = "fait" | "reporte";

/**
 * Cron nocturne : lance automatiquement un scrape RBQ une fois par jour, à
 * l'heure configurée, si SCRAPER_ENABLED=true. Idempotent — appelé à chaque
 * passage du worker, ne fait rien tant que l'heure n'est pas atteinte ou qu'un
 * run a déjà eu lieu aujourd'hui. Régions via SCRAPER_REGIONS (CSV).
 */
export async function scrapeAutoQuotidien(): Promise<void> {
  if ((process.env.SCRAPER_ENABLED ?? "false").toLowerCase() !== "true") return;
  const heureCible = Number(process.env.SCRAPER_HOUR ?? "3");
  const maintenant = new Date();
  if (maintenant.getHours() < heureCible) return;

  const debutJour = new Date(maintenant);
  debutJour.setHours(0, 0, 0, 0);
  const dejaAujourdhui = await (await prismaOrg()).db.scrapeRun.findFirst({
    where: { startedAt: { gte: debutJour } },
  });
  if (dejaAujourdhui) return;

  const regions = (process.env.SCRAPER_REGIONS ?? "Capitale-Nationale,Chaudière-Appalaches")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
  await planifierScrapeRbq({ regions });
}

/** Crée un ScrapeRun + planifie le job d'exécution (retour immédiat à l'UI). */
export async function planifierScrapeRbq(opts: RbqOptions): Promise<string> {
  const run = await (await prismaOrg()).db.scrapeRun.create({
    data: { organizationId: await getOrgId(), source: "RBQ", params: opts as unknown as Prisma.InputJsonValue, statut: "EN_COURS" },
  });
  await (await prismaOrg()).db.scheduledJob.create({
    data: {
      organizationId: await getOrgId(),
      type: "SCRAPE_LEADS",
      runAt: new Date(),
      status: "PENDING",
      payload: { runId: run.id, source: "RBQ", opts } as unknown as Prisma.InputJsonValue,
    },
  });
  return run.id;
}

/** Exécute un job SCRAPE_LEADS : lit la source, upsert, journalise le ScrapeRun. */
export async function traiterScrapeLeads(job: { payload: unknown }): Promise<IssueScrape> {
  const { runId, opts } = job.payload as { runId: string; source: string; opts: RbqOptions };

  // Écriture de progression non bloquante et throttlée (≥1 s entre deux writes)
  // pour alimenter la barre de progression live sans marteler la base.
  let dernierWrite = 0;
  let ecritureEnCours = false;
  const { db } = await prismaOrg();
  const rapporter = (p: ScrapeProgress) => {
    const now = Date.now();
    if (ecritureEnCours || now - dernierWrite < 1000) return;
    dernierWrite = now;
    ecritureEnCours = true;
    db.scrapeRun
      .update({ where: { id: runId }, data: { stats: p as unknown as Prisma.InputJsonValue } })
      .catch(ignorerErreur("actions/scrape-leads"))
      .finally(() => { ecritureEnCours = false; });
  };

  try {
    const { results, stats } = await fetchRbqLeads(opts, rapporter);
    const total = results.length;
    let importes = 0;
    for (const r of results) {
      try {
        const issue = await upsertLeadEntreprise(r);
        if (issue === "cree") stats.crees++;
        else if (issue === "fusionne") stats.fusionnes++;
        else stats.ignores++;
      } catch {
        stats.erreurs++;
      }
      importes++;
      rapporter({
        phase: "import",
        visitees: stats.visitees,
        trouves: total,
        importes,
        aImporter: total,
        crees: stats.crees,
        fusionnes: stats.fusionnes,
        ignores: stats.ignores,
        erreurs: stats.erreurs,
      });
    }
    await (await prismaOrg()).db.scrapeRun.update({
      where: { id: runId },
      data: {
        statut: "TERMINE",
        stats: stats as unknown as Prisma.InputJsonValue,
        finishedAt: new Date(),
      },
    });
    // Enchaîne l'enrichissement IA des nouveaux leads.
    await (await prismaOrg()).db.scheduledJob.create({
      data: { organizationId: await getOrgId(), type: "ENRICH_LEADS", runAt: new Date(), status: "PENDING", payload: {} },
    });
  } catch (e) {
    await (await prismaOrg()).db.scrapeRun.update({
      where: { id: runId },
      data: { statut: "ERREUR", erreurs: (e as Error).message.slice(0, 500), finishedAt: new Date() },
    });
  }
  return "fait";
}

/** Exécute un job ENRICH_LEADS : un lot, puis se replanifie s'il en reste. */
export async function traiterEnrichLeads(job: { id: string }): Promise<IssueScrape> {
  const { restants } = await enrichirLotLeads(10);
  if (restants > 0) {
    await (await prismaOrg()).db.scheduledJob.update({
      where: { id: job.id },
      data: { status: "PENDING", runAt: new Date(Date.now() + 5_000) },
    });
    return "reporte";
  }
  return "fait";
}

/**
 * Planifie le backfill web (site + réseaux) des leads jamais enrichis côté web.
 * Idempotent : ne crée pas de doublon si un ENRICH_WEBSITES est déjà en file.
 */
export async function planifierEnrichWebsites(): Promise<number> {
  const restants = await (await prismaOrg()).db.leadEntreprise.count({ where: { webEnrichedAt: null } });
  if (restants === 0) return 0;
  const dejaEnFile = await (await prismaOrg()).db.scheduledJob.findFirst({
    where: { type: "ENRICH_WEBSITES", status: "PENDING" },
  });
  if (!dejaEnFile) {
    await (await prismaOrg()).db.scheduledJob.create({
      data: { organizationId: await getOrgId(), type: "ENRICH_WEBSITES", runAt: new Date(), status: "PENDING", payload: {} },
    });
  }
  return restants;
}

/** Exécute un job ENRICH_WEBSITES : un lot web, puis se replanifie s'il en reste. */
export async function traiterEnrichWebsites(job: { id: string }): Promise<IssueScrape> {
  const { restants } = await enrichirLotSitesWeb(8);
  if (restants > 0) {
    await (await prismaOrg()).db.scheduledJob.update({
      where: { id: job.id },
      data: { status: "PENDING", runAt: new Date(Date.now() + 3_000) },
    });
    return "reporte";
  }
  return "fait";
}
