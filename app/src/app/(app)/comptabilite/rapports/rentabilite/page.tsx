import Link from "next/link";
import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { formatCAD } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { rentabiliteProjets } from "@/lib/accounting/reports";
import { ComptabiliteNav } from "../../comptabilite-nav";

export default async function RentabilitePage() {
  await requireFinance();
  const rows = await rentabiliteProjets(prisma);
  rows.sort((a, b) => Number(b.marge) - Number(a.marge));

  return (
    <div>
      <PageHeader title="Rentabilité par projet" description="Produits − charges (écritures comptabilisées)" />
      <ComptabiliteNav />
      <Card>
        <CardContent className="pt-6">
          {rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Aucune écriture rattachée à un projet pour l'instant.</p>
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Projet</TableHead><TableHead className="text-right">Produits</TableHead><TableHead className="text-right">Charges</TableHead><TableHead className="text-right">Marge</TableHead></TableRow></TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const marge = Number(r.marge);
                  return (
                    <TableRow key={r.projectId}>
                      <TableCell><Link href={`/projets/${r.projectId}`} className="hover:underline">{r.nom}</Link>{r.secteur && <span className="ml-2 text-xs text-muted-foreground">{r.secteur}</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCAD(Number(r.produits))}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCAD(Number(r.charges))}</TableCell>
                      <TableCell className={`text-right font-medium tabular-nums ${marge < 0 ? "text-destructive" : "text-success"}`}>{formatCAD(marge)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
