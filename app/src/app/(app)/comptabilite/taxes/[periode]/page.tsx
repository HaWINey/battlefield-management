import Link from "next/link";
import { notFound } from "next/navigation";
import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { cn, formatCAD, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { declarationTaxes } from "@/lib/accounting/declaration-taxes";
import { PostingError } from "@/lib/accounting/posting";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { partiesQuebec } from "@/lib/fuseau-quebec";

type Db = Parameters<typeof declarationTaxes>[0];

const ETAT: Record<string, string> = { a_venir: "À venir", en_cours: "En cours", a_produire: "À produire", passee: "Terminée" };

/** L6-09 : déclaration TPS/TVQ d'un trimestre, dans l'ordre du formulaire, à recopier dans Mon dossier (lecture seule). */
export default async function DeclarationTaxesPage({ params }: { params: { periode: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  let d: Awaited<ReturnType<typeof declarationTaxes>>;
  try {
    d = await declarationTaxes(db, decodeURIComponent(params.periode));
  } catch (e) {
    if (e instanceof PostingError) notFound();
    throw e;
  }
  const brouillons = d.controles.facturesBrouillon + d.controles.facturesFournisseurBrouillon + d.controles.ecrituresBrouillon;
  const annee = d.periode.slice(0, 4);

  return (
    <div>
      <PageHeader
        title={`Déclaration TPS/TVQ — ${d.label}`}
        description={`Du ${formatDate(d.du)} au ${formatDate(d.au)} · échéance ${formatDate(d.echeance)} · ${ETAT[d.etat] ?? d.etat}`}
        stats={[
          { label: d.sens === "remboursement" ? "Remboursement" : "Net à remettre", valeur: Math.abs(d.net), format: "cad", alerte: d.etat === "a_produire" && d.net > 0 },
          { label: "Pièces en brouillon dans le trimestre", valeur: brouillons, format: "nombre", alerte: brouillons > 0 },
        ]}
      >
        <Link href={annee === String(partiesQuebec(new Date()).annee) ? "/comptabilite/taxes" : `/comptabilite/taxes?annee=${annee}`} className="text-sm text-primary hover:underline">
          ← Tous les trimestres
        </Link>
      </PageHeader>
      <ComptabiliteNav />

      <div className="mb-4 rounded-md border border-warning-bord bg-warning-doux p-3 text-sm">
        Rien n&apos;est transmis à Revenu Québec : cette page donne les montants à recopier vous-même dans la déclaration
        (Mon dossier ou formulaire papier). Les numéros de lignes du formulaire sont à confirmer avec le comptable ; l&apos;ordre
        ci-dessous suit celui du formulaire.
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Montants à recopier</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-2 text-sm">
              {d.cases.map((c, i) => (
                <li key={c.cle} className={cn("flex items-baseline justify-between gap-3 border-b pb-2 last:border-0", c.cle === "net" && "pt-1 text-base font-semibold")}>
                  <span className={cn(c.calculee && c.cle !== "net" && "font-medium")}>
                    <span className="mr-2 text-muted-foreground tabular-nums">{i + 1}.</span>
                    {c.libelle}
                  </span>
                  <span className={cn("tabular-nums", c.cle === "net" && d.sens === "remboursement" && "text-success")}>{formatCAD(c.cle === "net" ? Math.abs(c.montant) : c.montant)}</span>
                </li>
              ))}
            </ol>
            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              {d.remise ? (
                <span className="text-muted-foreground">
                  Remise déjà enregistrée : <Link className="text-primary hover:underline" href={`/comptabilite/journal/${d.remise.id}`}>{d.remise.numero}</Link> ({formatDate(d.remise.date)})
                </span>
              ) : (d.etat === "a_produire" || d.etat === "passee") ? (
                <Link className="text-primary hover:underline" href={`/comptabilite/journal/nouvelle?op=remise&periode=${d.periode}`}>Enregistrer la remise</Link>
              ) : (
                <span className="text-muted-foreground">La remise s&apos;enregistre une fois le trimestre terminé.</span>
              )}
              <Link className="text-primary hover:underline" href={`/comptabilite/rapports/taxes?from=${d.du}&to=${d.au}`}>Rapport des taxes</Link>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Calculé du grand livre (écritures comptabilisées seulement, remises de taxes exclues). « Enregistrer la remise » inscrit le paiement dans les livres seulement : aucun paiement n&apos;est émis.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Avant de produire</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Controle n={d.controles.facturesBrouillon} label="facture(s) client en brouillon datée(s) dans le trimestre" href={`/comptabilite/factures?statut=BROUILLON&periode=perso&du=${d.du}&au=${d.au}`} />
            <Controle n={d.controles.facturesFournisseurBrouillon} label="facture(s) fournisseur en brouillon datée(s) dans le trimestre" href={`/comptabilite/fournisseurs?statut=BROUILLON&periode=perso&du=${d.du}&au=${d.au}`} />
            <Controle n={d.controles.ecrituresBrouillon} label="écriture(s) de journal en brouillon datée(s) dans le trimestre" href={`/comptabilite/journal?statut=BROUILLON&periode=perso&du=${d.du}&au=${d.au}`} />
            <p className="pt-1 text-xs text-muted-foreground">Une pièce en brouillon n&apos;est pas encore au grand livre : ses taxes ne sont pas dans les montants ci-contre.</p>
            {d.ventesParCompte.length > 0 && (
              <div className="pt-3">
                <p className="mb-1 font-medium">Ventes par compte de produits</p>
                <dl className="space-y-1">
                  {d.ventesParCompte.map((v) => (
                    <div key={v.numero} className="flex justify-between text-muted-foreground"><dt>{v.numero} {v.nom}</dt><dd className="tabular-nums">{formatCAD(v.montant)}</dd></div>
                  ))}
                </dl>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Détail vérifiable par compte</h2>
      <div className="grid gap-6 xl:grid-cols-2">
        {d.detail.map((c) => (
          <Card key={c.numero}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{c.libelle}</CardTitle>
                <span className="font-semibold tabular-nums">{formatCAD(c.total)}</span>
              </div>
            </CardHeader>
            <CardContent>
              {c.lignes.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune écriture dans le trimestre.</p>
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Écriture</TableHead><TableHead>Date</TableHead><TableHead>Description</TableHead><TableHead className="text-right">Débit</TableHead><TableHead className="text-right">Crédit</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {c.lignes.map((l, i) => (
                      <TableRow key={`${l.entryId}-${i}`}>
                        <TableCell><Link href={`/comptabilite/journal/${l.entryId}`} className="font-medium hover:underline">{l.numero}</Link></TableCell>
                        <TableCell className="whitespace-nowrap">{formatDate(l.date)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{l.description}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.debit ? formatCAD(l.debit) : ""}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.credit ? formatCAD(l.credit) : ""}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {c.tronque && <p className="mt-2 text-xs text-muted-foreground">Liste limitée aux 300 premières lignes ; le total compte toutes les lignes.</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function Controle({ n, label, href }: { n: number; label: string; href: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={cn(n === 0 && "text-muted-foreground")}>
        <Badge variant={n > 0 ? "destructive" : "outline"} className="mr-2 tabular-nums">{n}</Badge>
        {label}
      </span>
      {n > 0 && <Link href={href} className="whitespace-nowrap text-primary hover:underline">Voir</Link>}
    </div>
  );
}
