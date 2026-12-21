import { ignorerErreur } from "@/lib/journal";
import Link from "next/link";
import { Check, Circle, Minus } from "lucide-react";
import { listeCloture } from "@/lib/projects/cloture";
import { cn } from "@/lib/utils";
import { BoutonTerminer } from "./bouton-terminer";

/**
 * Clôture guidée (fiche du projet) : liste de fin cochée d'après les données, lien vers l'endroit où faire chaque
 * étape, et « Marquer le projet terminé » (si le projet n'est pas déjà terminé ou annulé). Composant SERVEUR.
 * `peutTerminer` : rôles qui peuvent changer le statut (ADMIN, OFFICE) ; sinon la liste seule.
 */
export async function ClotureGuidee({ projectId, peutTerminer = true }: { projectId: string; peutTerminer?: boolean }) {
  const l = await listeCloture(projectId).catch((e: unknown) => { ignorerErreur("projets")(e); return null; });
  if (!l) return null;
  const ouvert = l.status !== "TERMINE" && l.status !== "ANNULE";
  return (
    <div className="rounded-lg border bg-card p-4" data-cloture={l.complete ? "complete" : "en-cours"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Clôture du projet <span className="font-normal text-muted-foreground">({l.faites} sur {l.total})</span></p>
        {ouvert && peutTerminer && <BoutonTerminer projectId={projectId} complete={l.complete} restantes={l.total - l.faites} />}
      </div>
      <ul className="mt-3 space-y-1.5">
        {l.etapes.map((e) => (
          <li key={e.cle} className="flex items-start gap-2 text-sm" data-etape={e.cle} data-etat={e.etat}>
            {e.etat === "fait" ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : e.etat === "sans_objet" ? <Minus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
            <span className="flex-1">
              <span className={cn(e.etat === "fait" && "text-muted-foreground line-through decoration-muted-foreground/40", e.etat === "sans_objet" && "text-muted-foreground")}>{e.libelle}</span>
              {e.detail && <span className="block text-xs text-muted-foreground">{e.detail}</span>}
            </span>
            {e.etat === "a_faire" && <Link href={e.lien} className="shrink-0 text-xs font-medium text-primary hover:underline">Y aller</Link>}
          </li>
        ))}
      </ul>
    </div>
  );
}
