import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { formatCAD } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { balanceVerification } from "@/lib/accounting/reports";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { PeriodForm, resolvePeriod } from "../period-form";

export default async function BalancePage({ searchParams }: { searchParams: { to?: string } }) {
  await requireFinance();
  const { to, toStr } = resolvePeriod(searchParams);
  const bv = await balanceVerification(prisma, { dateTo: to });

  return (
    <div>
      <PageHeader title="Balance de vérification" description={`Au ${toStr}`} />
      <ComptabiliteNav />
      <PeriodForm action="/comptabilite/rapports/balance" to={toStr} single />
      <div className="mb-4">
        {bv.equilibre ? <Badge variant="default">Équilibrée</Badge> : <Badge variant="destructive">Déséquilibre</Badge>}
      </div>
      <Card>
        <CardContent className="pt-6">
          <Table>
            <TableHeader><TableRow><TableHead>Compte</TableHead><TableHead className="text-right">Débit</TableHead><TableHead className="text-right">Crédit</TableHead></TableRow></TableHeader>
            <TableBody>
              {bv.rows.map((r) => (
                <TableRow key={r.numero}>
                  <TableCell>{r.numero} · {r.nom}</TableCell>
                  <TableCell className="text-right tabular-nums">{Number(r.debit) ? formatCAD(Number(r.debit)) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{Number(r.credit) ? formatCAD(Number(r.credit)) : ""}</TableCell>
                </TableRow>
              ))}
              <TableRow className="border-t-2 font-bold">
                <TableCell>Totaux</TableCell>
                <TableCell className="text-right tabular-nums">{formatCAD(Number(bv.totalDebit))}</TableCell>
                <TableCell className="text-right tabular-nums">{formatCAD(Number(bv.totalCredit))}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
