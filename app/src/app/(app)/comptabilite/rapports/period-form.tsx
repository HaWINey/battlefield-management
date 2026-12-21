import { Button } from "@/components/ui/button";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

/** Sélecteur de période (formulaire GET, sans JS). */
export function PeriodForm({ action, from, to, single = false }: { action: string; from?: string; to?: string; single?: boolean }) {
  return (
    <form method="get" action={action} className="mb-6 flex flex-wrap items-end gap-3">
      {!single && (
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Du</label>
          <input type="date" name="from" defaultValue={from} className="h-9 rounded-md border border-input bg-background px-2 text-sm" />
        </div>
      )}
      <div className="space-y-1">
        <label className="text-xs text-muted-foreground">{single ? "Date" : "Au"}</label>
        <input type="date" name="to" defaultValue={to} className="h-9 rounded-md border border-input bg-background px-2 text-sm" />
      </div>
      <Button type="submit" variant="outline" size="sm">Appliquer</Button>
    </form>
  );
}

/**
 * Bornes par défaut : année courante / aujourd'hui, en jours de QUÉBEC. Les pièces sont datées à midi (ou minuit) UTC de
 * leur jour : un jour comptable va donc de 00:00:00 à 23:59:59.999 UTC (pas en heure de Québec).
 */
export function resolvePeriod(searchParams: { from?: string; to?: string }) {
  const aujourdhui = aujourdhuiQuebec();
  const fromStr = (searchParams.from ?? `${aujourdhui.slice(0, 4)}-01-01`).slice(0, 10);
  const toStr = (searchParams.to ?? aujourdhui).slice(0, 10);
  const from = new Date(`${fromStr}T00:00:00.000Z`);
  const to = new Date(`${toStr}T23:59:59.999Z`);
  return { from, to, fromStr, toStr };
}
