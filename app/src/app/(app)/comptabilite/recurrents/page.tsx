import { Prisma } from "@prisma/client";
import { requireComptabilite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { montantAmortissementMensuel } from "@/lib/accounting/documents";
import { PageHeader } from "@/components/page-header";
import { ComptabiliteNav } from "../comptabilite-nav";
import { getAccountingOptions } from "../actions";
import { RecurringSection, type RecurringRow } from "./recurring-section";
import { AssetsSection, type AssetRow } from "./assets-section";
import { LaborSection } from "./labor-section";

export default async function RecurrentsPage() {
  await requireComptabilite();
  const db = prismaPourOrg(prisma, await getOrgId());

  const [options, recurrings, assets, accounts] = await Promise.all([
    getAccountingOptions(),
    db.recurringExpense.findMany({
      orderBy: [{ actif: "desc" }, { prochaineDate: "asc" }],
      include: {
        compte: { select: { numero: true, nom: true } },
        compteBanque: { select: { numero: true, nom: true } },
        vendor: { select: { nom: true } },
        project: { select: { name: true } },
        taxCode: { select: { code: true } },
        _count: { select: { expenses: true } },
      },
    }),
    db.fixedAsset.findMany({
      orderBy: [{ actif: "desc" }, { nom: "asc" }],
      include: {
        compteActif: { select: { numero: true, nom: true } },
        compteAmortCumule: { select: { numero: true, nom: true } },
        compteDotation: { select: { numero: true, nom: true } },
      },
    }),
    db.account.findMany({
      where: { actif: true },
      orderBy: { numero: "asc" },
      select: { id: true, numero: true, nom: true, type: true, sousType: true },
    }),
  ]);

  // Cumul d'amortissement par immobilisation (écritures comptabilisées non contrepassées).
  const assetRows: AssetRow[] = await Promise.all(
    assets.map(async (a) => {
      const agg = await db.journalLine.aggregate({
        _sum: { credit: true },
        where: {
          accountId: a.compteAmortCumuleId,
          journalEntry: { sourceType: "AMORTISSEMENT", sourceId: { startsWith: `${a.id}:` }, statut: "COMPTABILISE", reversalOfId: null },
        },
      });
      const cumul = new Prisma.Decimal(agg._sum?.credit ?? 0);
      let dotation = 0;
      try {
        dotation = Number(montantAmortissementMensuel(a, cumul));
      } catch {
        dotation = 0;
      }
      return {
        id: a.id,
        nom: a.nom,
        categorie: a.categorie,
        actif: a.actif,
        cout: Number(a.coutAcquisition),
        residuelle: Number(a.valeurResiduelle),
        methode: a.methodeAmortissement,
        tauxOuDuree: Number(a.tauxOuDuree),
        dateAcquisition: a.dateAcquisition.toISOString(),
        cumul: Number(cumul),
        dotationMensuelle: dotation,
        compteActif: `${a.compteActif.numero} · ${a.compteActif.nom}`,
      };
    }),
  );

  const recurringRows: RecurringRow[] = recurrings.map((r) => ({
    id: r.id,
    nom: r.nom,
    actif: r.actif,
    montant: Number(r.montant),
    frequence: r.frequence,
    prochaineDate: r.prochaineDate.toISOString(),
    compte: `${r.compte.numero} · ${r.compte.nom}`,
    banque: `${r.compteBanque.numero} · ${r.compteBanque.nom}`,
    vendor: r.vendor?.nom ?? null,
    project: r.project?.name ?? null,
    taxCode: r.taxCode?.code ?? null,
    nbGenerees: r._count.expenses,
  }));

  // Pointages approuvés jamais comptabilisés (tous projets, toutes dates).
  const approuves = await prismaPourOrg(prisma, await getOrgId()).timeClockEntry.findMany({
    where: { approved: true, clockOut: { not: null }, heuresTravaillees: { not: null } },
    select: { id: true, heuresTravaillees: true },
  });
  const dejaPostes = new Set(
    (await db.journalEntry.findMany({
      where: { sourceType: "MAIN_OEUVRE", sourceId: { in: approuves.map((e) => e.id) }, reversalOfId: null, reversedBy: null },
      select: { sourceId: true },
    })).map((j) => j.sourceId as string),
  );
  const nonPostes = approuves.filter((e) => !dejaPostes.has(e.id));
  const heuresNonPostees = nonPostes.reduce((s, e) => s + Number(e.heuresTravaillees ?? 0), 0);

  const comptesActif = accounts.filter((c) => c.type === "ACTIF");
  const comptesCharges = accounts.filter((c) => c.type === "CHARGES");

  return (
    <div>
      <PageHeader
        title="Comptabilité"
        description="Récurrents — dépenses fixes, immobilisations et main-d'œuvre"
      />
      <ComptabiliteNav />
      <div className="space-y-8">
        <RecurringSection rows={recurringRows} options={options} />
        <AssetsSection rows={assetRows} comptesActif={comptesActif} comptesCharges={comptesCharges} />
        <LaborSection nbNonPostes={nonPostes.length} heuresNonPostees={heuresNonPostees} />
      </div>
    </div>
  );
}
