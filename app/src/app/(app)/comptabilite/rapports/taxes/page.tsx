import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { formatCAD } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { sommaireTaxes } from "@/lib/accounting/reports";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { PeriodForm, resolvePeriod } from "../period-form";

export default async function TaxesPage({ searchParams }: { searchParams: { from?: string; to?: string } }) {
  await requireFinance();
  const { from, to, fromStr, toStr } = resolvePeriod(searchParams);
  const t = await sommaireTaxes(prisma, { dateFrom: from, dateTo: to });

  return (
    <div>
      <PageHeader title="Sommaire TPS / TVQ" description={`Du ${fromStr} au ${toStr}`} />
      <ComptabiliteNav />
      <PeriodForm action="/comptabilite/rapports/taxes" from={fromStr} to={toStr} />
      <Card className="max-w-xl">
        <CardHeader><CardTitle>Déclaration de taxes</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <tbody>
              <Row label="TPS perçue sur les ventes" value={Number(t.tpsPercue)} />
              <Row label="Moins : CTI (TPS payée sur achats)" value={-Number(t.cti)} />
              <Row label="TPS nette à remettre" value={Number(t.tpsNette)} bold />
              <tr><td className="py-2" colSpan={2}></td></tr>
              <Row label="TVQ perçue sur les ventes" value={Number(t.tvqPercue)} />
              <Row label="Moins : RTI (TVQ payée sur achats)" value={-Number(t.rti)} />
              <Row label="TVQ nette à remettre" value={Number(t.tvqNette)} bold />
            </tbody>
            <tfoot>
              <tr className="border-t-2">
                <td className="py-3 text-base font-bold">Total à remettre</td>
                <td className="py-3 text-right text-base font-bold tabular-nums">{formatCAD(Number(t.aRemettre))}</td>
              </tr>
            </tfoot>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return (
    <tr className={bold ? "border-t font-semibold" : ""}>
      <td className="py-1 text-muted-foreground">{label}</td>
      <td className="py-1 text-right tabular-nums">{formatCAD(value)}</td>
    </tr>
  );
}
