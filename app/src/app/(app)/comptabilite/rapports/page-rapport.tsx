import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getIdentite } from "@/lib/organisation/parametres";
import { getOrgId } from "@/lib/organisation/contexte";
import { COLONNES, COMPARAISONS, PERIODES_RAPPORT, ymd, type DefinitionRapport, type OptionsRapport as Options, type TableauRapport } from "@/lib/accounting/rapports-detail";
import { ComptabiliteNav } from "../comptabilite-nav";
import { OptionsRapport } from "./options-rapport";
import { TableauRapportVue } from "./tableau-rapport";
import { MarquerRecent } from "./centre-rapports";

/**
 * Gabarit commun des rapports (lot 5) : bandeau, options, graphique(s), tableau.
 * À l'impression : en-tête de l'entreprise, sans menus ni options (règles [data-impression] de globals.css).
 */
export async function PageRapport({
  def,
  o,
  t,
  graphiques,
  avant,
}: {
  def: DefinitionRapport;
  o: Options;
  t: TableauRapport;
  graphiques?: React.ReactNode;
  avant?: React.ReactNode;
}) {
  const id = await getIdentite(await getOrgId());
  return (
    <div data-impression="">
      <MarquerRecent href={`/comptabilite/rapports/${def.nom}`} />
      <div className="print:hidden">
        <PageHeader title={t.titre} description={t.sousTitre} />
        <ComptabiliteNav />
        <Link href="/comptabilite/rapports" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-4 w-4" /> Tous les rapports
        </Link>
      </div>
      <div className="mb-4 hidden border-b-2 pb-3 print:block" style={{ borderColor: "hsl(var(--primary))" }}>
        <p className="text-lg font-bold">{id.nomEtRaison}</p>
        <p className="text-base font-semibold">{t.titre}</p>
        <p className="text-sm">{t.sousTitre}</p>
      </div>
      {avant}
      <OptionsRapport
        nom={def.nom}
        periodes={PERIODES_RAPPORT}
        comparaisons={COMPARAISONS}
        colonnes={COLONNES}
        valeurs={{ periode: o.periode, du: o.du || ymd(o.de), au: o.au || ymd(o.a), comparer: o.comparer, colonnes: o.colonnes, pct: o.pct }}
        avec={def.options}
      />
      {graphiques && <div className="mb-4 print:break-inside-avoid">{graphiques}</div>}
      <TableauRapportVue t={t} />
      {t.note && <p className="mt-2 text-xs text-muted-foreground">{t.note}</p>}
      <p className="mt-2 text-xs text-muted-foreground print:hidden">Cliquez sur un montant pour voir le détail des écritures.</p>
    </div>
  );
}

export function CarteGraphique({ titre, children, className }: { titre: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader className="pb-2"><CardTitle className="text-base">{titre}</CardTitle></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
