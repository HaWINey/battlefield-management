import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { RAPPORTS, lireOptions } from "@/lib/accounting/rapports-detail";
import { BarresEmpilees, BarresHorizontales } from "../../graphiques";
import { CarteGraphique, PageRapport } from "../page-rapport";

type Db = Parameters<(typeof RAPPORTS)[string]["construire"]>[0];

/** Dépenses par catégorie (comptes de charges du grand livre), par mois par défaut. */
export default async function DepensesCategoriePage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireFinance();
  const def = RAPPORTS["depenses-categorie"];
  const o = lireOptions(searchParams, { colonnes: def.colonnesDefaut });
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const t = await def.construire(db, o);
  const g = t.graphique ?? { tranches: [], series: [] };
  const lignes = g.series.map((x) => ({ cle: x.cle, label: x.label, montant: x.valeurs.reduce((s, v) => s + v, 0) }));
  const total = lignes.reduce((s, l) => s + Math.max(0, l.montant), 0);
  const graphiques = g.tranches.length > 1 ? (
    <div className="grid gap-4 lg:grid-cols-3">
      <CarteGraphique titre="Dépenses par période" className="lg:col-span-2"><BarresEmpilees tranches={g.tranches} series={g.series} /></CarteGraphique>
      <CarteGraphique titre="Répartition"><BarresHorizontales total={total} lignes={lignes} /></CarteGraphique>
    </div>
  ) : (
    <CarteGraphique titre="Répartition"><BarresHorizontales total={total} lignes={lignes} /></CarteGraphique>
  );
  return <PageRapport def={def} o={o} t={t} graphiques={graphiques} />;
}
