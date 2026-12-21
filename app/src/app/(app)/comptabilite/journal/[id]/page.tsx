import Link from "next/link";
import { notFound } from "next/navigation";
import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { formatCAD, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SOURCE_LABEL } from "@/lib/accounting/listes";
import { lienSourceEcriture } from "@/lib/accounting/source-ecriture";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { BoutonContrepasser } from "./bouton-contrepasser";
import { ORIGINES_OPERATION } from "@/lib/accounting/operations";

/** Détail d'une écriture du journal : lignes, pièce d'origine, contrepassation. */
export default async function EcriturePage({ params }: { params: { id: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId());
  const e = await db.journalEntry.findUnique({
    where: { id: params.id },
    include: {
      lignes: { orderBy: { ordre: "asc" }, include: { account: { select: { id: true, numero: true, nom: true } }, project: { select: { id: true, name: true } } } },
      reversalOf: { select: { id: true, numero: true } },
      reversedBy: { select: { id: true, numero: true } },
      createdBy: { select: { name: true } },
    },
  });
  if (!e) notFound();
  const source = await lienSourceEcriture(db, e.sourceType, e.sourceId);
  const totalD = e.lignes.reduce((s, l) => s + Number(l.debit), 0);
  const totalC = e.lignes.reduce((s, l) => s + Number(l.credit), 0);
  // Lot 6 : écriture manuelle / opération encore active → contrepassable d'ici (les pièces s'annulent depuis la pièce).
  const contrepassable = e.statut === "COMPTABILISE" && !e.reversedBy && !e.reversalOfId && (ORIGINES_OPERATION as readonly string[]).includes(e.sourceType);

  return (
    <div>
      <PageHeader title={`Écriture ${e.numero}`} description={e.description}>
        {source && <Button asChild variant="outline" size="sm"><Link href={source.href}>{source.label}</Link></Button>}
        {contrepassable && <BoutonContrepasser entryId={e.id} numero={e.numero} />}
      </PageHeader>
      <ComptabiliteNav />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <Badge variant={e.statut === "BROUILLON" ? "outline" : e.reversedBy ? "secondary" : "default"}>
          {e.statut === "BROUILLON" ? "Brouillon" : e.reversedBy ? "Contrepassée" : "Comptabilisée"}
        </Badge>
        <span>{formatDate(e.date)}</span>
        <span>· {SOURCE_LABEL[e.sourceType] ?? e.sourceType}</span>
        {e.createdBy?.name && <span>· par {e.createdBy.name}</span>}
        {e.reversalOf && <span>· contrepasse <Link className="text-primary hover:underline" href={`/comptabilite/journal/${e.reversalOf.id}`}>{e.reversalOf.numero}</Link></span>}
        {e.reversedBy && <span>· contrepassée par <Link className="text-primary hover:underline" href={`/comptabilite/journal/${e.reversedBy.id}`}>{e.reversedBy.numero}</Link></span>}
      </div>
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Compte</TableHead>
              <TableHead className="hidden md:table-cell">Description</TableHead>
              <TableHead className="hidden md:table-cell">Projet</TableHead>
              <TableHead className="text-right">Débit</TableHead>
              <TableHead className="text-right">Crédit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {e.lignes.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  <Link href={`/comptabilite/rapports/grand-livre?compte=${l.account.id}`} className="hover:underline">{l.account.numero} · {l.account.nom}</Link>
                </TableCell>
                <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{l.description ?? ""}</TableCell>
                <TableCell className="hidden text-sm md:table-cell">
                  {l.project ? <Link href={`/projets/${l.project.id}`} className="hover:underline">{l.project.name}</Link> : ""}
                </TableCell>
                <TableCell className="text-right tabular-nums">{Number(l.debit) ? formatCAD(Number(l.debit)) : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{Number(l.credit) ? formatCAD(Number(l.credit)) : ""}</TableCell>
              </TableRow>
            ))}
            <TableRow className="border-t-2 bg-muted/40 font-semibold hover:bg-muted/40">
              <TableCell>Total</TableCell>
              <TableCell className="hidden md:table-cell" />
              <TableCell className="hidden md:table-cell" />
              <TableCell className="text-right tabular-nums">{formatCAD(totalD)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCAD(totalC)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Une écriture comptabilisée ne se modifie pas : on la corrige par une contrepassation.
      </p>
    </div>
  );
}
