import Link from "next/link";
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, FileWarning } from "lucide-react";
import { requireFinance } from "@/lib/session";
import { runFinanceWatch } from "@/lib/accounting/finance-watch";
import { formatCAD, cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ComptabiliteNav } from "../comptabilite-nav";
import { ComptablePanel } from "./comptable-panel";

export const dynamic = "force-dynamic";

export default async function IaComptablePage() {
  await requireFinance();
  const watch = await runFinanceWatch();
  const rien =
    watch.doublonsDepenses.length === 0 &&
    watch.doublonsFactures.length === 0 &&
    watch.anomalies.length === 0;

  return (
    <div>
      <PageHeader
        title="Comptabilité"
        description="IA comptable — surveillance des finances et détection de doublons"
      />
      <ComptabiliteNav />

      <div className="space-y-6">
        {rien && (
          <Card className="border-success/40">
            <CardContent className="flex items-center gap-3 pt-6">
              <CheckCircle2 className="h-5 w-5 text-success" />
              <p className="text-sm">
                Aucun doublon ni anomalie détecté. La vérification tourne aussi
                automatiquement chaque jour — tu recevras une tâche si quelque chose apparaît.
              </p>
            </CardContent>
          </Card>
        )}

        {watch.doublonsDepenses.length > 0 && (
          <Card className="border-warning/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Copy className="h-4 w-4 text-warning" />
                Dépenses en double possibles ({watch.doublonsDepenses.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {watch.doublonsDepenses.map((d) => (
                  <li key={d.cle} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <strong>{d.fournisseur}</strong> —{" "}
                      {d.numeros.map((n, i) => (
                        <span key={d.ids[i]}>
                          {i > 0 && " et "}
                          <Link href={`/comptabilite/depenses/${d.ids[i]}`} className="font-medium text-primary hover:underline">
                            {n}
                          </Link>
                        </span>
                      ))}{" "}
                      <span className="text-muted-foreground">({d.dates.join(" / ")}, {d.joursEcart} j d&apos;écart)</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatCAD(d.total)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">
                Même fournisseur, même montant, à moins de 7 jours — vérifie si c&apos;est
                une vraie double saisie ou deux achats identiques légitimes.
              </p>
            </CardContent>
          </Card>
        )}

        {watch.doublonsFactures.length > 0 && (
          <Card className="border-warning/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileWarning className="h-4 w-4 text-warning" />
                Factures clients en double possibles ({watch.doublonsFactures.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {watch.doublonsFactures.map((f) => (
                  <li key={f.cle} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <strong>{f.client}</strong> —{" "}
                      {f.numeros.map((n, i) => (
                        <span key={f.ids[i]}>
                          {i > 0 && " et "}
                          <Link href={`/comptabilite/factures/${f.ids[i]}`} className="font-medium text-primary hover:underline">
                            {n}
                          </Link>
                        </span>
                      ))}{" "}
                      <span className="text-muted-foreground">({f.dates.join(" / ")})</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatCAD(f.total)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {watch.anomalies.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="h-4 w-4 text-primary" />
                Anomalies ({watch.anomalies.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {watch.anomalies.map((a, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span
                      className={cn(
                        "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                        a.gravite === "critique" ? "bg-destructive" : a.gravite === "attention" ? "bg-warning" : "bg-muted-foreground",
                      )}
                    />
                    {a.href ? (
                      <Link href={a.href} className="group flex-1 hover:text-primary">
                        {a.message}
                        <ExternalLink className="ml-1 inline h-3 w-3 opacity-0 transition group-hover:opacity-100" />
                      </Link>
                    ) : (
                      a.message
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        <ComptablePanel configured={!!process.env.OPENROUTER_API_KEY} />
      </div>
    </div>
  );
}
