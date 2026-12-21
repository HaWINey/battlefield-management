import Link from "next/link";
import { notFound } from "next/navigation";
import { Receipt, FileDown } from "lucide-react";
import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { formatCAD, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { ExpenseDeleteButton } from "./expense-delete-button";

export default async function DepenseDetailPage({ params }: { params: { id: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId());

  const d = await db.expense.findUnique({
    where: { id: params.id },
    include: {
      vendor: true,
      compte: { select: { numero: true, nom: true } },
      compteBanque: { select: { numero: true, nom: true } },
      taxCode: { select: { code: true } },
      project: { select: { id: true, name: true } },
    },
  });
  if (!d) notFound();

  const [recu, ecriture] = await Promise.all([
    d.receiptDocumentId
      ? prismaPourOrg(prisma, await getOrgId()).document.findUnique({ where: { id: d.receiptDocumentId } })
      : Promise.resolve(null),
    db.journalEntry.findFirst({
      // reversedBy: null → l'écriture courante, pas une ancienne version contrepassée
      where: { sourceType: "DEPENSE", sourceId: d.id, reversalOfId: null, reversedBy: null },
      include: { lignes: { include: { account: { select: { numero: true, nom: true } } }, orderBy: { ordre: "asc" } } },
    }),
  ]);

  const recuImage = recu?.type?.startsWith("image/");
  const recuPdf = recu?.type === "application/pdf";

  return (
    <div>
      <PageHeader
        title={`Dépense ${d.numero}`}
        description={`${d.vendor?.nom ?? "Fournisseur inconnu"} · ${formatDate(d.date)}`}
      >
        {recu && (
          <Button asChild variant="outline" size="sm">
            <a href={`/api/files/${recu.id}?download=1`}>
              <FileDown className="h-4 w-4" /> Télécharger le reçu
            </a>
          </Button>
        )}
        <Button asChild variant="outline" size="sm">
          <Link href={`/comptabilite/depenses/${d.id}/modifier`}>Modifier</Link>
        </Button>
        <ExpenseDeleteButton expenseId={d.id} />
      </PageHeader>
      <ComptabiliteNav />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="text-base">Détails</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Row label="Fournisseur" value={d.vendor?.nom ?? "—"} />
              <Row label="Date" value={formatDate(d.date)} />
              <Row label="Compte de charge" value={`${d.compte.numero} · ${d.compte.nom}`} />
              <Row label="Payé par" value={`${d.compteBanque.numero} · ${d.compteBanque.nom}`} />
              {d.project && (
                <Row
                  label="Projet"
                  value={<Link href={`/projets/${d.project.id}`} className="text-primary hover:underline">{d.project.name}</Link>}
                />
              )}
              {d.note && (
                <div>
                  <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Description</p>
                  <p className="whitespace-pre-wrap">{d.note}</p>
                </div>
              )}
              <div className="border-t pt-3">
                <Row label="Sous-total" value={formatCAD(Number(d.montant))} mono />
                <Row label={`TPS${d.taxCode ? ` (${d.taxCode.code})` : ""}`} value={formatCAD(Number(d.tps))} mono />
                <Row label="TVQ" value={formatCAD(Number(d.tvq))} mono />
                <div className="mt-1 flex items-center justify-between border-t pt-2 text-base font-bold">
                  <span>Total</span>
                  <span className="tabular-nums">{formatCAD(Number(d.total))}</span>
                </div>
              </div>
            </CardContent>
          </Card>

          {ecriture && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Écriture {ecriture.numero}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {ecriture.lignes.map((l) => (
                    <li key={l.id} className="flex items-center justify-between py-1.5">
                      <span className="text-muted-foreground">{l.account.numero} · {l.account.nom}</span>
                      <span className="tabular-nums">
                        {Number(l.debit) > 0 ? `Dr ${formatCAD(Number(l.debit))}` : `Cr ${formatCAD(Number(l.credit))}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Receipt className="h-4 w-4 text-primary" /> Reçu / justificatif
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!recu ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Aucun reçu attaché à cette dépense.
              </p>
            ) : recuImage ? (
              <a href={`/api/files/${recu.id}`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/files/${recu.id}?w=800`}
                  alt={recu.nom}
                  className="w-full rounded-md border object-contain"
                />
              </a>
            ) : recuPdf ? (
              <iframe
                src={`/api/files/${recu.id}`}
                title={recu.nom}
                className="h-[70vh] w-full rounded-md border"
              />
            ) : (
              <a href={`/api/files/${recu.id}`} className="text-sm text-primary hover:underline">
                {recu.nom}
              </a>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className={mono ? "tabular-nums" : undefined}>{value}</span>
    </div>
  );
}
