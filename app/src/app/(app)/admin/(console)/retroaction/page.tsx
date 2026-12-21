import Link from "next/link";
import type { StatutFeedback } from "@prisma/client";
import { exigerConsole } from "@/lib/console/garde";
import { LIBELLE_STATUT_RETROACTION, STATUTS_RETROACTION, listerRetroactions } from "@/lib/retroaction/retroaction";
import { PageHeader } from "@/components/page-header";
import { FormulaireConsole } from "@/components/console/formulaire";
import { formatDateTime, cn } from "@/lib/utils";
import { statutRetroactionConsole } from "../actions";

export const dynamic = "force-dynamic";

/** Console (module 13 R26) : signalements « Signaler un problème » de toutes les entreprises, changement de statut. */
export default async function PageRetroaction({ searchParams }: { searchParams?: { statut?: string } }) {
  await exigerConsole();
  const statut = STATUTS_RETROACTION.includes(searchParams?.statut as StatutFeedback) ? (searchParams!.statut as StatutFeedback) : null;
  const liste = await listerRetroactions({ statut });
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Console de la plateforme" title="Rétroaction" description="Problèmes signalés depuis l'application (toutes les entreprises)." />
      <nav className="flex flex-wrap gap-2 text-sm">
        {[null, ...STATUTS_RETROACTION].map((s) => (
          <Link key={s ?? "tous"} href={s ? `/admin/retroaction?statut=${s}` : "/admin/retroaction"} className={cn("rounded-full border px-3 py-1", s === statut ? "border-primary font-medium" : "text-muted-foreground")}>
            {s ? LIBELLE_STATUT_RETROACTION[s] : "Tous"}
          </Link>
        ))}
      </nav>
      {liste.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun signalement.</p>
      ) : (
        <ul className="space-y-3" data-retroactions="">
          {liste.map((f) => (
            <li key={f.id} className="space-y-2 rounded-lg border p-3 text-sm" data-retroaction={f.id}>
              <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                <span>{formatDateTime(f.createdAt)} · {f.organisation} · {f.userNom}</span>
                <span className="font-mono">{f.url}</span>
              </div>
              <p className="whitespace-pre-line">{f.message}</p>
              <div className="flex flex-wrap items-center gap-3">
                {f.captureCle && <a className="text-primary underline" href={`/api/plateforme/retroaction/${f.organizationId}/${f.id}`} target="_blank" rel="noreferrer">Capture d&apos;écran</a>}
                <FormulaireConsole action={statutRetroactionConsole.bind(null, f.organizationId, f.id)} bouton="Changer" variante="outline" succes="Statut changé" className="flex items-center gap-2">
                  <select name="statut" defaultValue={f.statut} className="h-8 rounded-md border bg-background px-2 text-sm" aria-label="Statut">
                    {STATUTS_RETROACTION.map((s) => <option key={s} value={s}>{LIBELLE_STATUT_RETROACTION[s]}</option>)}
                  </select>
                </FormulaireConsole>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
