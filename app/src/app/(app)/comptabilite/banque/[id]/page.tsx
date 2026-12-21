import { notFound } from "next/navigation";
import { requireComptabilite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { formatCAD } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { reconciliationSummary } from "@/lib/accounting/bank";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { ImportCsvCard } from "./reconcile-panel";
import { TransactionsPanel, type TxLigne } from "./transactions-panel";
import { LIBELLE_CATEGORIE, SANS_DEPENSE, cataloguer, type CategorieBanque } from "@/lib/banque/cataloguer";

export default async function BankReconcilePage({ params }: { params: { id: string } }) {
  await requireComptabilite();
  const db = prismaPourOrg(prisma, await getOrgId());
  const ba = await db.bankAccount.findUnique({ where: { id: params.id }, include: { account: true } });
  if (!ba) notFound();
  const sum = await reconciliationSummary(db, ba.id);
  const rapproche = Number(sum.ecart) === 0;

  // Plan 20 étape 3 : pièces liées (dépense, paiement) et listes du formulaire « Créer la dépense ».
  const idsDepenses = sum.transactions.filter((t) => t.lienType === "EXPENSE" && t.lienId).map((t) => t.lienId as string);
  const idsPaiements = sum.transactions.filter((t) => t.lienType === "PAYMENT" && t.lienId).map((t) => t.lienId as string);
  const [depenses, paiements, comptes, codesTaxe, vendeurs] = await Promise.all([
    idsDepenses.length ? db.expense.findMany({ where: { id: { in: idsDepenses } }, select: { id: true, numero: true, vendor: { select: { nom: true } } } }) : [],
    idsPaiements.length ? db.payment.findMany({ where: { id: { in: idsPaiements } }, select: { id: true, numero: true, invoiceId: true, billId: true } }) : [],
    db.account.findMany({ where: { type: "CHARGES", actif: true }, select: { id: true, numero: true, nom: true }, orderBy: { numero: "asc" } }),
    db.taxCode.findMany({ where: { actif: true }, select: { id: true, code: true, nom: true }, orderBy: { code: "asc" } }),
    db.vendor.findMany({ where: { actif: true }, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 1000 }),
  ]);
  const depParId = new Map(depenses.map((d) => [d.id, d]));
  const payParId = new Map(paiements.map((x) => [x.id, x]));
  const lignes: TxLigne[] = sum.transactions.map((t) => {
    const cat = t.categorie ? { categorie: t.categorie as CategorieBanque, contrepartie: t.contrepartie } : cataloguer(t.description, Number(t.montant));
    let lienLibelle: string | null = null, lienHref: string | null = null;
    if (t.lienType === "EXPENSE" && t.lienId) {
      const d = depParId.get(t.lienId);
      if (d) { lienLibelle = `${d.numero}${d.vendor?.nom ? ` · ${d.vendor.nom}` : ""}`; lienHref = `/comptabilite/depenses/${d.id}`; }
    } else if (t.lienType === "PAYMENT" && t.lienId) {
      const x = payParId.get(t.lienId);
      if (x) { lienLibelle = x.numero; lienHref = x.invoiceId ? `/comptabilite/factures/${x.invoiceId}` : x.billId ? `/comptabilite/fournisseurs/${x.billId}` : null; }
    }
    return {
      id: t.id, date: t.date.toISOString().slice(0, 10), description: t.description, montant: Number(t.montant),
      categorie: cat.categorie, libelleCategorie: LIBELLE_CATEGORIE[cat.categorie] ?? null, contrepartie: cat.contrepartie,
      statut: t.statut, lienAuto: t.lienAuto, lienLibelle, lienHref,
      depensePossible: Number(t.montant) < 0 && !SANS_DEPENSE.has(cat.categorie),
    };
  });
  const comptesCharge = comptes.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }));
  const taxes = codesTaxe.map((x) => ({ id: x.id, libelle: `${x.code} — ${x.nom}` }));
  const fournisseurs = vendeurs.map((v) => ({ valeur: v.id, libelle: v.nom }));

  return (
    <div>
      <PageHeader title={ba.nom} description={`Compte GL ${ba.account.numero} · ${ba.account.nom}`} />
      <ComptabiliteNav />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Solde au grand livre" value={formatCAD(Number(sum.soldeGL))} />
        <Stat label="Total relevé (importé)" value={formatCAD(Number(sum.totalReleve))} />
        <Stat label="Rapproché" value={formatCAD(Number(sum.totalRapproche))} />
        <Stat label="Écart" value={formatCAD(Number(sum.ecart))} highlight={!rapproche} />
      </div>
      <div className="mb-4">
        {rapproche
          ? <Badge variant="default">Rapproché : solde GL = montants rapprochés</Badge>
          : <Badge variant="secondary">{sum.nbNonRapproche} transaction(s) non rapprochée(s)</Badge>}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1"><ImportCsvCard bankAccountId={ba.id} /></div>
        <div className="lg:col-span-2">
          <TransactionsPanel bankAccountId={ba.id} transactions={lignes} comptesCharge={comptesCharge} taxes={taxes} fournisseurs={fournisseurs} />
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="mb-1 text-xs text-muted-foreground">{label}</p>
        <p className={`text-lg font-bold tabular-nums ${highlight ? "text-warning" : ""}`}>{value}</p>
      </CardContent>
    </Card>
  );
}
