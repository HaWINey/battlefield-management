import { RefreshCw } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { LeadsTable } from "./leads-table";
import { ScrapeButton } from "./scrape-button";
import { EnrichButton } from "./enrich-button";
import { ImportWebLeads } from "./import-web-leads";
import { ScrapeProgressBar } from "./scrape-progress";
import type { ScrapeProgress } from "@/lib/scrapers/types";

interface ScrapeStats {
  visitees?: number;
  trouves?: number;
  crees?: number;
  fusionnes?: number;
  erreurs?: number;
}

export default async function AdminLeadsPage() {
  await requireRole("ADMIN");

  const [rows, dernierRun, parStatut, aEnrichir] = await Promise.all([
    (await prismaOrg()).db.leadEntreprise.findMany({ orderBy: { createdAt: "desc" }, take: 1000 }),
    (await prismaOrg()).db.scrapeRun.findFirst({ orderBy: { startedAt: "desc" } }),
    (await prismaOrg()).db.leadEntreprise.groupBy({ by: ["status"], _count: { _all: true } }),
    (await prismaOrg()).db.leadEntreprise.count({ where: { status: "NEW" } }),
  ]);

  const regions = Array.from(new Set(rows.map((r) => r.region).filter((r): r is string => !!r))).sort();
  const compte = (s: string) => parStatut.find((p) => p.status === s)?._count._all ?? 0;
  const stats = (dernierRun?.stats ?? {}) as ScrapeStats;

  return (
    <div>
      <PageHeader
        title="Prospection — Leads d'entreprises"
        description="Entreprises de construction du Québec importées du registre RBQ, scorées par l'IA."
      >
        {aEnrichir > 0 && <EnrichButton restants={aEnrichir} />}
        <ImportWebLeads />
        <ScrapeButton />
      </PageHeader>

      <ScrapeProgressBar
        initial={
          dernierRun
            ? {
                statut: dernierRun.statut,
                stats: (dernierRun.stats as unknown as ScrapeProgress) ?? null,
                startedAt: dernierRun.startedAt.toISOString(),
              }
            : null
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Total leads</p><p className="text-2xl font-bold tabular-nums">{rows.length}</p></CardContent></Card>
        <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Qualifiés</p><p className="text-2xl font-bold tabular-nums text-success">{compte("QUALIFIED")}</p></CardContent></Card>
        <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">À enrichir (NEW)</p><p className="text-2xl font-bold tabular-nums">{aEnrichir}</p></CardContent></Card>
        <Card>
          <CardContent className="pt-6">
            <p className="flex items-center gap-1 text-xs text-muted-foreground"><RefreshCw className="h-3 w-3" /> Dernier scrape</p>
            {dernierRun ? (
              <>
                <p className="text-sm font-medium">
                  {dernierRun.statut === "EN_COURS" ? "En cours…" : dernierRun.statut === "ERREUR" ? "Erreur" : "Terminé"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(dernierRun.startedAt)}
                  {stats.crees != null ? ` · ${stats.crees} créés, ${stats.fusionnes ?? 0} fusionnés` : ""}
                </p>
                {dernierRun.erreurs && <p className="text-xs text-destructive">{dernierRun.erreurs}</p>}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Aucun run</p>
            )}
          </CardContent>
        </Card>
      </div>

      <LeadsTable rows={rows} regions={regions} />
    </div>
  );
}
