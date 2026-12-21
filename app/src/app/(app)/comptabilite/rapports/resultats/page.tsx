import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { RAPPORTS, lireOptions, periodeComparee } from "@/lib/accounting/rapports-detail";
import { BarresComparees, BarresHorizontales, GraphiqueMensuel } from "../../graphiques";
import { CarteGraphique, PageRapport } from "../page-rapport";

type Db = Parameters<(typeof RAPPORTS)[string]["construire"]>[0];

/** État des résultats façon QuickBooks : comparaison, colonnes par mois/trimestre, % des produits, détail au clic. */
export default async function ResultatsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireFinance();
  const def = RAPPORTS.resultats;
  const o = lireOptions(searchParams, { colonnes: def.colonnesDefaut });
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const t = await def.construire(db, o);
  const s = Object.fromEntries((t.graphique?.series ?? []).map((x) => [x.cle, x.valeurs]));
  const tranches = t.graphique?.tranches ?? [];
  const comp = periodeComparee(o.de, o.a, o.comparer);
  // Top des charges : lignes de comptes de charges (valeur courante = total).
  const iTotal = tranches.length > 1 ? tranches.length : 0;
  const debutCharges = t.lignes.findIndex((l) => l.cle === "cout" || l.cle === "charges");
  const finCharges = t.lignes.findIndex((l) => l.cle === "t-charges");
  const charges = t.lignes
    .slice(debutCharges, finCharges)
    .filter((l) => !l.style && typeof l.valeurs[iTotal] === "number")
    .map((l) => ({ cle: l.cle, label: l.label, montant: l.valeurs[iTotal] as number, href: l.liens?.[iTotal] ?? undefined }))
    .sort((a, b) => b.montant - a.montant);
  const totalCharges = charges.reduce((x, c) => x + Math.max(0, c.montant), 0);

  const graphiques = (
    <div className="grid gap-4 lg:grid-cols-3">
      <CarteGraphique titre={tranches.length > 1 ? "Produits, charges et bénéfice par période" : comp ? "Comparaison" : "Produits et charges"} className="lg:col-span-2">
        {tranches.length > 1 ? (
          <GraphiqueMensuel resume donnees={tranches.map((m, i) => ({ mois: m, produits: s.produits[i], charges: s.charges[i], net: s.net[i] }))} />
        ) : (
          <BarresComparees
            labels={{ actuel: "Période choisie", compare: comp ? (o.comparer === "annee" ? "Année précédente" : "Période précédente") : "—" }}
            groupes={[
              { label: "Produits", actuel: s.produits[0], compare: s["produits-compare"]?.[0] ?? 0 },
              { label: "Charges", actuel: s.charges[0], compare: s["charges-compare"]?.[0] ?? 0 },
              { label: "Bénéfice net", actuel: s.net[0], compare: s["net-compare"]?.[0] ?? 0 },
            ]}
          />
        )}
      </CarteGraphique>
      <CarteGraphique titre="Principales charges">
        <BarresHorizontales total={totalCharges} lignes={charges.slice(0, 8)} />
      </CarteGraphique>
    </div>
  );
  return <PageRapport def={def} o={o} t={t} graphiques={graphiques} />;
}
