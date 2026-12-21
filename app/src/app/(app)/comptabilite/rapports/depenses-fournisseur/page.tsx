import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { RAPPORTS, lireOptions } from "@/lib/accounting/rapports-detail";
import { BarresEmpilees, BarresHorizontales } from "../../graphiques";
import { CarteGraphique, PageRapport } from "../page-rapport";

type Db = Parameters<(typeof RAPPORTS)[string]["construire"]>[0];

/** Dépenses et factures fournisseurs par fournisseur (avant taxes). */
export default async function DepensesFournisseurPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireFinance();
  const def = RAPPORTS["depenses-fournisseur"];
  const o = lireOptions(searchParams, { colonnes: def.colonnesDefaut });
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const t = await def.construire(db, o);
  const g = t.graphique ?? { tranches: [], series: [] };
  const total = t.lignes.find((l) => l.cle === "total")?.valeurs[g.tranches.length > 1 ? g.tranches.length : 0];
  const lignes = t.lignes.filter((l) => l.cle !== "total").slice(0, 10).map((l) => {
    const i = g.tranches.length > 1 ? g.tranches.length : 0;
    return { cle: l.cle, label: l.label, montant: Number(l.valeurs[i] ?? 0), href: l.liens?.[i] ?? undefined };
  });
  const graphiques = (
    <div className="grid gap-4 lg:grid-cols-3">
      <CarteGraphique titre="Principaux fournisseurs" className={g.tranches.length > 1 ? "" : "lg:col-span-3"}><BarresHorizontales total={Number(total ?? 0)} lignes={lignes} /></CarteGraphique>
      {g.tranches.length > 1 && <CarteGraphique titre="Par période" className="lg:col-span-2"><BarresEmpilees tranches={g.tranches} series={g.series} /></CarteGraphique>}
    </div>
  );
  return <PageRapport def={def} o={o} t={t} graphiques={graphiques} />;
}
