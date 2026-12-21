import Link from "next/link";
import { cn, formatCAD } from "@/lib/utils";
import type { TableauRapport } from "@/lib/accounting/rapports-detail";

const pct = (v: number) => `${v.toLocaleString("fr-CA", { maximumFractionDigits: 1 })} %`;

/** Tableau d'un rapport (lot 5) : sections, sous-totaux, montants cliquables vers le grand livre ou la liste d'origine. */
export function TableauRapportVue({ t }: { t: TableauRapport }) {
  const larges = t.colonnes.length > 5;
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className={cn("w-full border-collapse text-sm", larges && "min-w-[900px]")}>
        <thead>
          <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
            <th className="sticky left-0 z-10 bg-muted/90 px-3 py-2 text-left font-medium backdrop-blur">{t.libelleColonne}</th>
            {t.colonnes.map((c) => (
              <th key={c.cle} className={cn("whitespace-nowrap px-3 py-2 font-medium", c.type === "texte" ? "text-left" : "text-right")}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.lignes.map((l) => {
            const section = l.style === "section";
            const groupe = l.style === "groupe";
            const total = l.style === "total";
            const grand = l.style === "grand-total";
            return (
              <tr
                key={l.cle}
                className={cn(
                  "border-b border-border/50 last:border-0",
                  section && "bg-muted/20",
                  grand && "border-t-2 border-t-border bg-muted/30",
                  !section && !groupe && !total && !grand && "hover:bg-muted/30",
                )}
              >
                <td
                  className={cn(
                    "sticky left-0 z-10 bg-card px-3 py-1.5",
                    section && "bg-muted/20 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground",
                    groupe && "font-medium",
                    (total || grand) && "font-semibold",
                    grand && "bg-muted/30",
                    l.niveau === 1 && !grand && "pl-6",
                    l.niveau === 2 && "pl-10",
                    total && "pl-6",
                  )}
                >
                  {l.hrefLabel ? <Link href={l.hrefLabel} className="hover:underline">{l.label}</Link> : l.label}
                </td>
                {t.colonnes.map((c, i) => {
                  const v = l.valeurs[i];
                  const lien = l.liens?.[i];
                  let contenu: React.ReactNode = null;
                  if (typeof v === "number") contenu = v === 0 && !total && !grand ? null : c.type === "pct" ? pct(v) : formatCAD(v);
                  else if (typeof v === "string") contenu = v;
                  const ecart = c.cle === "ecart" || c.cle === "ecartPct";
                  return (
                    <td
                      key={c.cle}
                      className={cn(
                        "px-3 py-1.5",
                        c.type === "texte" ? "max-w-[28rem] truncate text-left" : "whitespace-nowrap text-right tabular-nums",
                        (total || grand) && "font-semibold",
                        grand && l.cle === "net" && typeof v === "number" && c.type === "montant" && !ecart && (v < 0 ? "text-rose-600 dark:text-rose-400" : "text-success"),
                        (c.cle === "pct" || ecart || c.cle === "compare") && "text-muted-foreground",
                      )}
                      title={c.type === "texte" && typeof v === "string" ? v : undefined}
                    >
                      {lien && contenu !== null ? (
                        <Link href={lien} className="underline-offset-2 hover:text-primary hover:underline">{contenu}</Link>
                      ) : contenu}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
