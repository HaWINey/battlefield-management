import Link from "next/link";
import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { cn, formatCAD, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trimestresTaxes, type Trimestre } from "@/lib/accounting/tableau-bord";
import { ComptabiliteNav } from "../comptabilite-nav";
import { partiesQuebec } from "@/lib/fuseau-quebec";

const ETAT: Record<Trimestre["etat"], { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  a_venir: { label: "À venir", variant: "outline" },
  en_cours: { label: "En cours", variant: "secondary" },
  a_produire: { label: "À produire", variant: "destructive" },
  passee: { label: "Terminée", variant: "default" },
};

type Db = Parameters<typeof trimestresTaxes>[0];

/** TPS/TVQ par trimestre (Exemple déclare aux 3 mois) : perçue − CTI/RTI = à remettre, échéance et remises enregistrées. */
export default async function TaxesPage({ searchParams }: { searchParams: { annee?: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const courante = partiesQuebec(new Date()).annee;
  const annee = Math.min(courante, Math.max(2020, parseInt(searchParams.annee ?? "", 10) || courante));
  const ts = await trimestresTaxes(db, annee);
  const remises = await db.journalEntry.findMany({
    where: { sourceType: "REMISE_TAXES", statut: "COMPTABILISE", date: { gte: new Date(annee, 0, 1), lt: new Date(annee + 1, 0, 1) } },
    orderBy: { date: "asc" },
    select: { id: true, numero: true, date: true, description: true, lignes: { select: { debit: true } } },
  });
  const total = ts.reduce((s, t) => s + t.aRemettre, 0);
  const aProduire = ts.find((t) => t.etat === "a_produire");

  return (
    <div>
      <PageHeader
        title="TPS et TVQ"
        description="Déclarations trimestrielles : taxes perçues moins les CTI/RTI des achats, tirées du grand livre."
        stats={[
          { label: aProduire ? `À remettre ${aProduire.label}` : "À remettre (année)", valeur: aProduire ? aProduire.aRemettre : total, format: "cad", alerte: Boolean(aProduire && aProduire.aRemettre > 0) },
          { label: "TPS nette (année)", valeur: ts.reduce((s, t) => s + t.tpsNette, 0), format: "cad" },
          { label: "TVQ nette (année)", valeur: ts.reduce((s, t) => s + t.tvqNette, 0), format: "cad" },
          { label: "Remises enregistrées", valeur: remises.length, format: "nombre" },
        ]}
      >
        <div className="flex items-center gap-1 text-sm">
          {[courante - 2, courante - 1, courante].map((a) => (
            <Link key={a} href={a === courante ? "/comptabilite/taxes" : `/comptabilite/taxes?annee=${a}`} className={cn("rounded-full px-3 py-1", a === annee ? "bg-primary text-primary-foreground" : "bg-muted hover:text-foreground")}>
              {a}
            </Link>
          ))}
        </div>
      </PageHeader>
      <ComptabiliteNav />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {ts.map((t) => (
          <Card key={t.numero} className={cn(t.etat === "a_produire" && "border-rose-500/60")}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{t.label}</CardTitle>
                <Badge variant={ETAT[t.etat].variant}>{ETAT[t.etat].label}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">{formatDate(t.du)} au {formatDate(t.au)}</p>
            </CardHeader>
            <CardContent>
              {t.etat === "a_venir" ? (
                <p className="text-sm text-muted-foreground">Pas encore commencé.</p>
              ) : (
                <dl className="space-y-1 text-sm">
                  <Ligne label="TPS perçue" v={t.tpsPercue} />
                  <Ligne label="− CTI (achats)" v={-t.cti} />
                  <Ligne label="TPS nette" v={t.tpsNette} fort />
                  <Ligne label="TVQ perçue" v={t.tvqPercue} />
                  <Ligne label="− RTI (achats)" v={-t.rti} />
                  <Ligne label="TVQ nette" v={t.tvqNette} fort />
                  <div className="mt-2 flex justify-between border-t pt-2 font-semibold">
                    <dt>{t.aRemettre < 0 ? "Remboursement" : "À remettre"}</dt>
                    <dd className={cn("tabular-nums", t.aRemettre < 0 && "text-success")}>{formatCAD(Math.abs(t.aRemettre))}</dd>
                  </div>
                  {t.remises !== 0 && <Ligne label="Remises enregistrées dans le trimestre" v={t.remises} />}
                  <p className="pt-1 text-xs text-muted-foreground">Échéance : {formatDate(t.echeance)}</p>
                  <Link className="text-xs font-medium text-primary hover:underline" href={`/comptabilite/taxes/${t.annee}-T${t.numero}`}>Déclaration à recopier</Link>
                  <Link className="ml-3 text-xs text-primary hover:underline" href={`/comptabilite/rapports/taxes?from=${t.du}&to=${t.au}`}>Voir le détail</Link>
                  {(t.etat === "a_produire" || t.etat === "passee") && (
                    <Link className="ml-3 text-xs text-primary hover:underline" href={`/comptabilite/journal/nouvelle?op=remise&periode=${t.annee}-T${t.numero}`}>Enregistrer la remise</Link>
                  )}
                </dl>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle className="text-base">Remises enregistrées</CardTitle></CardHeader>
        <CardContent>
          {remises.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune remise de taxes enregistrée au grand livre pour {annee}.</p>
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>N°</TableHead><TableHead>Date</TableHead><TableHead>Description</TableHead><TableHead className="text-right">Montant</TableHead></TableRow></TableHeader>
              <TableBody>
                {remises.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell><Link href={`/comptabilite/journal/${r.id}`} className="font-medium hover:underline">{r.numero}</Link></TableCell>
                    <TableCell>{formatDate(r.date)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{r.description}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCAD(r.lignes.reduce((s, l) => s + Number(l.debit), 0))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Trimestres civils ; l&apos;échéance est la fin du mois qui suit le trimestre. « Déclaration à recopier » donne les montants dans l&apos;ordre du formulaire : rien n&apos;est transmis à Revenu Québec. « Enregistrer la remise » inscrit le paiement dans les livres seulement (aucun paiement n&apos;est émis) ; le suivi « produite / payée » de chaque déclaration viendra plus tard.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function Ligne({ label, v, fort }: { label: string; v: number; fort?: boolean }) {
  return (
    <div className={cn("flex justify-between", fort ? "font-medium" : "text-muted-foreground")}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatCAD(v)}</dd>
    </div>
  );
}
