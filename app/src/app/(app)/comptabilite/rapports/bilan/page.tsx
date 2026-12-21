import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { Badge } from "@/components/ui/badge";
import { RAPPORTS, lireOptions } from "@/lib/accounting/rapports-detail";
import { Composition } from "../../graphiques";
import { CarteGraphique, PageRapport } from "../page-rapport";

type Db = Parameters<(typeof RAPPORTS)[string]["construire"]>[0];

/** Bilan à une date (fin de la période), comparaison et colonnes de fin de mois / trimestre. */
export default async function BilanPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireFinance();
  const def = RAPPORTS.bilan;
  // Ancien lien « ?to=AAAA-MM-JJ » : bilan à cette date.
  const sp = searchParams.to && !searchParams.periode ? { ...searchParams, periode: "perso", du: `${searchParams.to.slice(0, 4)}-01-01`, au: searchParams.to } : searchParams;
  const o = lireOptions(sp, { colonnes: def.colonnesDefaut });
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const t = await def.construire(db, o);
  const series = t.graphique?.series ?? [];
  const seg = (p: string) => series.filter((x) => x.cle.startsWith(`${p}:`)).map((x) => ({ label: x.label, montant: x.valeurs[0] }));
  const capitaux = series.find((x) => x.cle === "capitaux")?.valeurs.at(-1) ?? 0;
  const graphiques = (
    <CarteGraphique titre="Composition du bilan">
      <Composition blocs={[
        { label: "Actif", segments: seg("actif") },
        { label: "Passif et capitaux propres", segments: [...seg("passif"), { label: "Capitaux propres", montant: capitaux }] },
      ]} />
    </CarteGraphique>
  );
  return (
    <PageRapport
      def={def}
      o={o}
      t={t}
      graphiques={graphiques}
      avant={<div className="mb-3">{t.note ? <Badge variant="destructive">{t.note}</Badge> : <Badge variant="default">Équilibré : actif = passif + capitaux propres</Badge>}</div>}
    />
  );
}
