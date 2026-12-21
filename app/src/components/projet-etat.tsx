import { AlertTriangle, ArrowRight, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { EtatProjet } from "@/lib/projects/tableau";
import type { Jalon } from "@/lib/projects/jalons";

/** Jour « AAAA-MM-JJ » → « 3 déc. » (sans décalage de fuseau). */
const jourCourt = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Haut de la fiche d'un projet : « où on en est » (étape, avancée, prochaine action, alertes) et la frise des jalons,
 * de la signature au paiement. Composant serveur, aucune action ; les calculs sont dans lib/projects/tableau.ts et jalons.ts.
 */
export function EtatDuProjet({ etat, jalons }: { etat: EtatProjet; jalons: Jalon[] }) {
  return (
    <div className="mb-6 rounded-lg border bg-card p-4" data-etat-projet={etat.etape}>
      <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
        <div className="min-w-[14rem] flex-1">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Où on en est</p>
          <p className="mt-0.5 text-lg font-semibold leading-tight">
            {etat.libelle}
            {etat.detail && <span className={cn("ml-2 text-sm font-normal", etat.enRetard ? "text-destructive" : "text-muted-foreground")}>{etat.detail}</span>}
          </p>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={etat.avancee} aria-valuemin={0} aria-valuemax={100}>
              <div className={cn("h-full rounded-full", etat.enRetard ? "bg-destructive" : etat.avancee >= 100 ? "bg-success" : "bg-primary")} style={{ width: `${Math.max(etat.avancee, etat.avancee > 0 ? 3 : 0)}%` }} />
            </div>
            <span className="text-sm font-medium tabular-nums">{etat.avanceeSource === "dates" ? `≈ ${etat.avancee} % (d'après les dates)` : `${etat.avancee} %`}</span>
          </div>
        </div>
        <div className="min-w-[14rem] flex-1">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Prochaine action</p>
          {etat.prochaine ? (
            <p className={cn("mt-0.5 flex items-start gap-1.5 text-sm", etat.prochaine.urgent && "font-medium text-destructive")}>
              <ArrowRight className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {etat.prochaine.texte}
                {etat.prochaine.echeance && <span className="block text-xs font-normal text-muted-foreground">{etat.prochaine.urgent ? "dû le" : "d'ici le"} {jourCourt(etat.prochaine.echeance)}</span>}
              </span>
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-muted-foreground">Rien à faire pour l&apos;instant.</p>
          )}
          {etat.alertes.length > 0 && (
            <p className="mt-2 flex flex-wrap gap-1 text-xs" data-alertes>
              {etat.alertes.map((a) => (
                <span key={a} className="inline-flex items-center gap-1 rounded bg-destructive-doux px-1.5 py-0.5 text-destructive"><AlertTriangle className="h-3 w-3" />{a}</span>
              ))}
            </p>
          )}
        </div>
      </div>

      {jalons.length > 0 && (
        <ol className="mt-4 flex gap-1 overflow-x-auto border-t pt-3" data-jalons>
          {jalons.map((j, i) => (
            <li key={j.cle} className="flex min-w-[5.5rem] flex-1 flex-col items-center text-center">
              <div className="flex w-full items-center">
                <span className={cn("h-0.5 flex-1", i === 0 ? "bg-transparent" : j.etat === "a_venir" ? "bg-muted" : "bg-success")} />
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-2xs",
                    j.etat === "fait" ? "border-success bg-success text-white" : j.etat === "en_cours" ? "border-primary bg-background text-primary" : "border-muted bg-background text-muted-foreground",
                  )}
                >
                  {j.etat === "fait" ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className={cn("h-0.5 flex-1", i === jalons.length - 1 ? "bg-transparent" : jalons[i + 1].etat === "a_venir" || j.etat !== "fait" ? "bg-muted" : "bg-success")} />
              </div>
              <span className={cn("mt-1 text-xs", j.etat === "en_cours" ? "font-semibold" : j.etat === "a_venir" ? "text-muted-foreground" : "")}>{j.libelle}</span>
              <span className="text-xs text-muted-foreground">{[j.date ? jourCourt(j.date) : null, j.detail].filter(Boolean).join(" · ") || " "}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
