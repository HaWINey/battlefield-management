import Link from "next/link";
import { notFound } from "next/navigation";
import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { formatCAD, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { billStatutLabel, billStatutVariant } from "@/lib/accounting/labels";
import { BillActions } from "./bill-actions";

export default async function BillDetailPage({ params }: { params: { id: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId());
  const b = await db.bill.findUnique({
    where: { id: params.id },
    include: {
      vendor: true,
      project: { select: { id: true, name: true } },
      lignes: { include: { compte: { select: { numero: true, nom: true } }, taxCode: { select: { code: true } } }, orderBy: { ordre: "asc" } },
      payments: { orderBy: { date: "asc" } },
    },
  });
  if (!b) notFound();

  const paye = b.payments.reduce((s, p) => s + Number(p.montant), 0);
  const restant = Number(b.total) - paye;
  const ecriture = await db.journalEntry.findFirst({ where: { sourceType: "FACTURE_FOURNISSEUR", sourceId: b.id, reversalOfId: null }, select: { numero: true } });
  const banques = await db.account.findMany({ where: { numero: { in: ["1000", "1010", "1050", "2050"] }, actif: true }, select: { id: true, numero: true, nom: true } });

  return (
    <div>
      <PageHeader title={`Facture fournisseur ${b.numero}`} description={b.vendor.nom} />
      <div className="mb-4 flex items-center gap-3">
        <Badge variant={billStatutVariant[b.statut]}>{billStatutLabel[b.statut]}</Badge>
        {ecriture && <span className="text-sm text-muted-foreground">Écriture {ecriture.numero}</span>}
        {b.project && <span className="text-sm text-muted-foreground">· Projet : <Link href={`/projets/${b.project.id}`} className="hover:underline">{b.project.name}</Link></span>}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Lignes</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Description</TableHead><TableHead>Compte</TableHead><TableHead>Taxe</TableHead><TableHead className="text-right">Montant</TableHead></TableRow></TableHeader>
              <TableBody>
                {b.lignes.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{l.description}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{l.compte.numero} · {l.compte.nom}</TableCell>
                    <TableCell className="text-sm">{l.taxCode?.code ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCAD(Number(l.montant))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="ml-auto mt-4 w-full max-w-xs space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Sous-total</span><span className="tabular-nums">{formatCAD(Number(b.sousTotal))}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">TPS</span><span className="tabular-nums">{formatCAD(Number(b.tps))}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">TVQ</span><span className="tabular-nums">{formatCAD(Number(b.tvq))}</span></div>
              <div className="flex justify-between border-t pt-1 font-semibold"><span>Total</span><span className="tabular-nums">{formatCAD(Number(b.total))}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Payé</span><span className="tabular-nums">{formatCAD(paye)}</span></div>
              <div className="flex justify-between font-medium"><span>Solde dû</span><span className="tabular-nums">{formatCAD(restant)}</span></div>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <BillActions billId={b.id} statut={b.statut} restant={restant} banques={banques} />
          {b.payments.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Paiements</CardTitle></CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {b.payments.map((p) => (<li key={p.id} className="flex justify-between"><span>{formatDate(p.date)} · {p.numero}</span><span className="tabular-nums">{formatCAD(Number(p.montant))}</span></li>))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
