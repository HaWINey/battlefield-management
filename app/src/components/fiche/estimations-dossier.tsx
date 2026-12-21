import Link from "next/link";
import { Bot, Wand2 } from "lucide-react";
import { formatCAD } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { STATUT_ESTIMATION, type EstimationDossier } from "@/lib/estimate/dossier";

/**
 * Bloc « Estimations » de l'onglet Soumissions des fiches lead et client : estimations du dossier
 * (y compris celles pas encore envoyées) + boutons de l'étape ③, précédée du rendu IA (étape ②).
 */
export function EstimationsDossier({ estimations, nouvelle, rendu }: { estimations: EstimationDossier[]; nouvelle?: string; rendu?: string }) {
  return (
    <div data-estimations-dossier>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
        <p className="text-sm font-medium">Estimations ({estimations.length})</p>
        <span className="flex flex-wrap gap-2">
          {rendu && (
            <Link href={rendu}><Button size="sm" variant="outline"><Wand2 className="h-4 w-4" /> Rendu IA</Button></Link>
          )}
          {nouvelle && <Link href={nouvelle}><Button size="sm"><Bot className="h-4 w-4" /> Soumission (estimateur)</Button></Link>}
        </span>
      </div>
      {estimations.length === 0 ? (
        <p className="p-4 text-center text-sm text-muted-foreground">Aucune estimation. Astuce : faites le rendu IA avant, il pourra être joint à la soumission.</p>
      ) : (
        <ul className="divide-y">
          {estimations.map((e) => (
            <li key={e.id}>
              <Link href={`/estimations/${e.id}`} className="flex items-center justify-between gap-3 p-3 text-sm hover:bg-muted/50">
                <span className="min-w-0 truncate font-medium">{e.titre}</span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="tabular-nums">{e.prix !== null ? formatCAD(e.prix) : "—"}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{STATUT_ESTIMATION[e.statut] ?? e.statut}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
