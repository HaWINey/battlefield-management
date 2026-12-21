import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleDot, FileText, Landmark, Receipt, TrendingUp } from "lucide-react";
import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { cn, formatCAD, formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { donneesTableauBord } from "@/lib/accounting/tableau-bord";
import { bornesPeriode } from "@/lib/accounting/listes";
import { ComptabiliteNav } from "./comptabilite-nav";
import { BarreArgent, BarresHorizontales, GraphiqueMensuel } from "./graphiques";
import { partiesQuebec } from "@/lib/fuseau-quebec";

type Db = Parameters<typeof donneesTableauBord>[0];

const PERIODES_DEP = [
  { value: "mois", label: "Ce mois" },
  { value: "trimestre", label: "Ce trimestre" },
  { value: "annee", label: "Cette année" },
  { value: "douze_mois", label: "12 mois" },
] as const;

/** Tableau de bord comptable façon QuickBooks (lot 1). */
export default async function ComptabilitePage({ searchParams }: { searchParams: { dep?: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const banqueVisible = await accesBanqueCourant();
  const dep = PERIODES_DEP.find((p) => p.value === searchParams.dep)?.value ?? "annee";
  const b = bornesPeriode(dep);
  const d = await donneesTableauBord(db, { banque: banqueVisible, periodeDepenses: { de: b.de!, a: new Date(Math.min(b.a!.getTime(), Date.now())) } });
  const aEncaisser = d.ventes.filter((s) => s.cle === "ouvert" || s.cle === "retard").reduce((s, x) => s + x.montant, 0);
  const aPayer = d.achats.filter((s) => s.cle !== "paye").reduce((s, x) => s + x.montant, 0);
  const totalEntrees = d.tresorerie.reduce((s, t) => s + t.entrees, 0);
  const totalSorties = d.tresorerie.reduce((s, t) => s + t.sorties, 0);

  return (
    <div>
      <PageHeader
        title="Comptabilité"
        description="Vue d'ensemble : ventes, achats, résultat, taxes et trésorerie."
        stats={[
          { label: `Résultat net ${partiesQuebec(new Date()).annee}`, valeur: d.annee.net, format: "cad", icone: <TrendingUp />, positif: d.annee.net > 0, alerte: d.annee.net < 0, href: "/comptabilite/rapports/resultats" },
          { label: "À encaisser", valeur: aEncaisser, format: "cad", icone: <FileText />, href: "/comptabilite/factures?statut=ouvertes", detail: d.ventes.find((s) => s.cle === "retard")?.montant ? `dont ${formatCAD(d.ventes.find((s) => s.cle === "retard")!.montant)} en retard` : undefined },
          { label: "À payer", valeur: aPayer, format: "cad", icone: <Receipt />, href: "/comptabilite/fournisseurs?statut=ouvertes" },
          { label: `TPS/TVQ ${d.taxes.label}`, valeur: d.taxes.aRemettre, format: "cad", icone: <Landmark />, href: "/comptabilite/taxes", detail: `échéance ${d.taxes.echeance}`, alerte: d.taxes.etat === "a_produire" && d.taxes.aRemettre > 0 },
        ]}
      />
      <ComptabiliteNav />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center justify-between text-base">Ventes <Lien href="/comptabilite/factures">Factures</Lien></CardTitle></CardHeader>
          <CardContent><BarreArgent segments={d.ventes} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center justify-between text-base">Achats <Lien href="/comptabilite/depenses">Dépenses</Lien></CardTitle></CardHeader>
          <CardContent><BarreArgent segments={d.achats} /></CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-base">
              Résultat des 12 derniers mois
              <Lien href="/comptabilite/rapports/resultats">État des résultats</Lien>
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {partiesQuebec(new Date()).annee} à ce jour : produits {formatCAD(d.annee.produits)} · charges {formatCAD(d.annee.charges)} ·{" "}
              <span className={cn("font-medium", d.annee.net >= 0 ? "text-success" : "text-rose-600 dark:text-rose-400")}>net {formatCAD(d.annee.net)}</span>
            </p>
          </CardHeader>
          <CardContent><GraphiqueMensuel donnees={d.mensuel} /></CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">À faire</CardTitle></CardHeader>
          <CardContent>
            {d.aFaire.length === 0 ? (
              <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-success" /> Tout est à jour.</p>
            ) : (
              <ul className="divide-y">
                {d.aFaire.map((a) => (
                  <li key={a.label}>
                    <Link href={a.href} className="group flex items-start gap-2.5 py-2.5 text-sm">
                      {a.ton === "alerte" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" /> : <CircleDot className={cn("mt-0.5 h-4 w-4 shrink-0", a.ton === "attention" ? "text-warning" : "text-muted-foreground")} />}
                      <span className="flex-1">
                        <span className="group-hover:underline">{a.label}</span>
                        {a.detail && <span className="block text-xs text-muted-foreground">{a.detail}</span>}
                      </span>
                      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className={cn("mt-4 grid gap-4", d.banque ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Dépenses par catégorie</CardTitle>
            <div className="flex flex-wrap gap-1 pt-1">
              {PERIODES_DEP.map((p) => (
                <Link key={p.value} href={p.value === "annee" ? "/comptabilite" : `/comptabilite?dep=${p.value}`} scroll={false} className={cn("rounded-full px-2.5 py-0.5 text-xs", dep === p.value ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground")}>
                  {p.label}
                </Link>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-2xl font-bold tabular-nums">{formatCAD(d.depensesTotal)}</p>
            <BarresHorizontales
              total={d.depensesTotal}
              lignes={d.depensesCategories.map((c) => ({
                cle: c.numero || c.nom, label: c.numero ? `${c.numero} · ${c.nom}` : c.nom, montant: c.montant,
                href: c.id ? `/comptabilite/rapports/grand-livre?compte=${c.id}` : undefined,
              }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Trésorerie prévue (90 jours)</CardTitle>
            <p className="text-xs text-muted-foreground">Factures ouvertes à encaisser, factures fournisseurs et dépenses récurrentes à payer, selon leur échéance.</p>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {d.tresorerie.map((t) => {
                const max = Math.max(1, ...d.tresorerie.flatMap((x) => [x.entrees, x.sorties]));
                return (
                  <div key={t.label}>
                    <div className="mb-1 flex justify-between text-xs text-muted-foreground"><span>{t.label}</span><span className={cn("font-medium tabular-nums", t.entrees - t.sorties >= 0 ? "text-success" : "text-rose-600 dark:text-rose-400")}>{formatCAD(t.entrees - t.sorties)}</span></div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2"><div className="h-2 rounded-full bg-success/80" style={{ width: `${Math.max(1, (t.entrees / max) * 100)}%` }} /><span className="shrink-0 text-xs tabular-nums">+{formatCAD(t.entrees)}</span></div>
                      <div className="flex items-center gap-2"><div className="h-2 rounded-full bg-rose-500/70" style={{ width: `${Math.max(1, (t.sorties / max) * 100)}%` }} /><span className="shrink-0 text-xs tabular-nums">−{formatCAD(t.sorties)}</span></div>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-4 flex justify-between border-t pt-3 text-sm">
              <span className="text-muted-foreground">Net sur 90 jours</span>
              <span className={cn("font-semibold tabular-nums", totalEntrees - totalSorties >= 0 ? "text-success" : "text-rose-600 dark:text-rose-400")}>{formatCAD(totalEntrees - totalSorties)}</span>
            </p>
          </CardContent>
        </Card>

        {d.banque && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="flex items-center justify-between text-base">Comptes bancaires <Lien href="/comptabilite/banque">Banque</Lien></CardTitle></CardHeader>
            <CardContent>
              {d.banque.comptes.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun compte bancaire.</p>
              ) : (
                <ul className="divide-y">
                  {d.banque.comptes.map((c) => {
                    const ecart = c.soldeBanque === null ? null : Math.round((c.soldeBanque - c.soldeLivre) * 100) / 100;
                    return (
                      <li key={c.id} className="py-2.5">
                        <Link href={`/comptabilite/banque/${c.id}`} className="group block">
                          <div className="flex justify-between gap-2 text-sm font-medium"><span className="truncate group-hover:underline">{c.nom}{c.carte && <span className="ml-1 text-xs font-normal text-muted-foreground">(solde dû)</span>}</span><span className="tabular-nums">{formatCAD(c.soldeBanque ?? c.soldeLivre)}</span></div>
                          <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                            <span>Au grand livre : {formatCAD(c.soldeLivre)}{ecart ? <span className="text-warning"> (écart {formatCAD(ecart)})</span> : null}</span>
                            {c.aClasser > 0 && <span className="text-warning">{c.aClasser} à classer</span>}
                          </div>
                          {c.soldeLe && <div className="text-xs text-muted-foreground">Solde lu le {formatDateTime(c.soldeLe)}</div>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function Lien({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex items-center gap-1 text-xs font-normal text-primary hover:underline">
      {children} <ArrowRight className="h-3 w-3" />
    </Link>
  );
}
