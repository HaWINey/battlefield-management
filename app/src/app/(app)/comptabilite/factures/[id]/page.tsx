import Link from "next/link";
import { notFound } from "next/navigation";
import { FileDown } from "lucide-react";
import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { formatCAD, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { invoiceStatutLabel, invoiceStatutVariant } from "@/lib/accounting/labels";
import { BoutonRecu } from "./bouton-recu";
import { InvoiceActions } from "./invoice-actions";

export default async function FactureDetailPage({ params }: { params: { id: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId());
  const f = await db.invoice.findUnique({
    where: { id: params.id },
    include: {
      client: true,
      project: { select: { id: true, name: true } },
      lignes: { include: { compteProduit: { select: { numero: true, nom: true } }, taxCode: { select: { code: true } } }, orderBy: { ordre: "asc" } },
      payments: { orderBy: { date: "asc" } },
    },
  });
  if (!f) notFound();

  const paye = f.payments.reduce((s, p) => s + Number(p.montant), 0);
  const restant = Number(f.total) - paye;
  const ecriture = await db.journalEntry.findFirst({ where: { sourceType: "FACTURE_CLIENT", sourceId: f.id, reversalOfId: null, reversedBy: null }, select: { id: true, numero: true } });
  const banques = await db.account.findMany({ where: { numero: { in: ["1000", "1010", "1050"] }, actif: true }, select: { id: true, numero: true, nom: true } });

  return (
    <div>
      <PageHeader title={`Facture ${f.numero}`} description={f.client.name}>
        <Button asChild variant="outline" size="sm">
          <a href={`/api/export/facture/${f.id}`} target="_blank" rel="noreferrer">
            <FileDown className="h-4 w-4" /> PDF
          </a>
        </Button>
      </PageHeader>
      <div className="mb-4 flex items-center gap-3">
        <Badge variant={invoiceStatutVariant[f.statut]}>{invoiceStatutLabel[f.statut]}</Badge>
        {ecriture && <span className="text-sm text-muted-foreground">Écriture {ecriture.numero}</span>}
        {f.project && <span className="text-sm text-muted-foreground">· Projet : <Link href={`/projets/${f.project.id}`} className="hover:underline">{f.project.name}</Link></span>}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Lignes</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Description</TableHead><TableHead>Compte</TableHead><TableHead>Taxe</TableHead><TableHead className="text-right">Montant</TableHead></TableRow></TableHeader>
              <TableBody>
                {f.lignes.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{l.description}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{l.compteProduit.numero} · {l.compteProduit.nom}</TableCell>
                    <TableCell className="text-sm">{l.taxCode?.code ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCAD(Number(l.montant))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="ml-auto mt-4 w-full max-w-xs space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Sous-total</span><span className="tabular-nums">{formatCAD(Number(f.sousTotal))}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">TPS</span><span className="tabular-nums">{formatCAD(Number(f.tps))}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">TVQ</span><span className="tabular-nums">{formatCAD(Number(f.tvq))}</span></div>
              <div className="flex justify-between border-t pt-1 font-semibold"><span>Total</span><span className="tabular-nums">{formatCAD(Number(f.total))}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Payé</span><span className="tabular-nums">{formatCAD(paye)}</span></div>
              <div className="flex justify-between font-medium"><span>Solde dû</span><span className="tabular-nums">{formatCAD(restant)}</span></div>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <InvoiceActions invoiceId={f.id} statut={f.statut} restant={restant} banques={banques} />
          {f.payments.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Encaissements</CardTitle></CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {f.payments.map((p) => (
                    <li key={p.id}>
                      <div className="flex justify-between"><span>{formatDate(p.date)} · {p.numero}</span><span className="tabular-nums">{formatCAD(Number(p.montant))}</span></div>
                      {Number(p.montant) > 0 && f.statut !== "ANNULEE" && <BoutonRecu paymentId={p.id} envoyeLe={p.recuEnvoyeLe ? formatDate(p.recuEnvoyeLe) : null} />}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
