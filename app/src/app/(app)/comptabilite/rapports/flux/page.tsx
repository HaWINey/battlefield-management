import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { formatCAD } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { fluxTresorerie } from "@/lib/accounting/reports";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { PeriodForm, resolvePeriod } from "../period-form";

export default async function FluxPage({ searchParams }: { searchParams: { from?: string; to?: string } }) {
  await requireFinance();
  const { from, to, fromStr, toStr } = resolvePeriod(searchParams);
  const f = await fluxTresorerie(prisma, { dateFrom: from, dateTo: to });
  const totalEntrees = f.entrees.reduce((s, c) => s + Number(c.net), 0);
  const totalSorties = f.sorties.reduce((s, c) => s + Number(c.net), 0);

  return (
    <div>
      <PageHeader title="Flux de trésorerie" description={`Du ${fromStr} au ${toStr}`} />
      <ComptabiliteNav />
      <PeriodForm action="/comptabilite/rapports/flux" from={fromStr} to={toStr} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="pt-6">
            <div className="mb-3 flex justify-between text-sm">
              <span className="text-muted-foreground">Trésorerie au début de la période</span>
              <span className="font-medium tabular-nums">{formatCAD(Number(f.ouverture))}</span>
            </div>

            <h3 className="mb-1 font-semibold">Entrées</h3>
            {f.entrees.length === 0 ? (
              <p className="py-1 text-sm text-muted-foreground">Aucune entrée.</p>
            ) : (
              <ul className="text-sm">
                {f.entrees.map((c) => (
                  <li key={c.sourceType} className="flex justify-between py-0.5">
                    <span className="text-muted-foreground">{c.label}</span>
                    <span className="tabular-nums text-success">{formatCAD(Number(c.net))}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mb-4 mt-1 flex justify-between border-t pt-1 font-medium">
              <span>Total des entrées</span>
              <span className="tabular-nums text-success">{formatCAD(totalEntrees)}</span>
            </div>

            <h3 className="mb-1 font-semibold">Sorties</h3>
            {f.sorties.length === 0 ? (
              <p className="py-1 text-sm text-muted-foreground">Aucune sortie.</p>
            ) : (
              <ul className="text-sm">
                {f.sorties.map((c) => (
                  <li key={c.sourceType} className="flex justify-between py-0.5">
                    <span className="text-muted-foreground">{c.label}</span>
                    <span className="tabular-nums text-destructive">{formatCAD(Number(c.net))}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-1 flex justify-between border-t pt-1 font-medium">
              <span>Total des sorties</span>
              <span className="tabular-nums text-destructive">{formatCAD(totalSorties)}</span>
            </div>

            <div className="mt-4 flex justify-between border-t-2 pt-3 font-semibold">
              <span>Variation de trésorerie</span>
              <span className={`tabular-nums ${Number(f.variation) >= 0 ? "text-success" : "text-destructive"}`}>
                {formatCAD(Number(f.variation))}
              </span>
            </div>
            <div className="mt-2 flex justify-between text-lg font-bold">
              <span>Trésorerie à la fin de la période</span>
              <span className="tabular-nums">{formatCAD(Number(f.cloture))}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardContent className="pt-6">
            <h3 className="mb-2 font-semibold">Soldes par compte</h3>
            <ul className="text-sm">
              {f.soldesComptes.map((c) => (
                <li key={c.numero} className="flex justify-between py-1">
                  <span className="text-muted-foreground">{c.numero} · {c.nom}</span>
                  <span className="tabular-nums">{formatCAD(Number(c.solde))}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Comptes de trésorerie seulement (encaisse, caisse, épargne). La carte de
              crédit apparaît au passif, pas ici.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
