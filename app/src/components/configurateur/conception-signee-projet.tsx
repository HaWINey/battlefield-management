import Link from "next/link";
import { Box } from "lucide-react";
import { signaturesDeProjet } from "@/lib/configurateur-3d/serveur/signature";
import { Chantier3dProjet } from "./chantier-3d-projet";
import { isOfficeOrAbove, requireUser } from "@/lib/session";

/**
 * Fiche projet : « Conception 3D de référence (version N) » (I1), la version du configurateur figée à la signature.
 * Rien d'affiché sans version signée. `peutModifier` : liste d'achat, tâches du Gantt et export ébéniste depuis la
 * dernière version signée (Chantier3dProjet).
 */
export async function ConceptionSigneeProjet({ projectId, peutModifier = false }: { projectId: string; peutModifier?: boolean }) {
  const liste = await signaturesDeProjet(projectId).catch(() => []);
  if (!liste.length) return null;
  // l'éditeur reste au bureau ; le terrain a la visionneuse (bouton « Conception 3D (chantier) »)
  const bureau = isOfficeOrAbove((await requireUser()).role);
  return (
    <div className="rounded-lg border bg-card p-4" data-conception-signee>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold"><Box className="h-4 w-4 text-primary" /> Conception 3D signée</p>
        <Link href={`/m/conception/${projectId}?retour=projet`} className="inline-flex min-h-10 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-muted" data-bouton-conception>
          <Box className="h-4 w-4" /> Conception 3D (chantier)
        </Link>
      </div>
      <ul className="space-y-1.5 text-sm">
        {liste.map((s) => (
          <li key={s.id} className="flex flex-wrap items-baseline gap-x-2">
            <a href={s.chemin} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">{s.libelle}</a>
            <span className="text-xs text-muted-foreground">
              {s.numero ? `${s.avenantId ? "avenant" : "soumission"} ${s.numero}, ` : ""}signée le {new Date(s.signeeLe).toLocaleDateString("fr-CA", { timeZone: "America/Toronto" })}
              {bureau && <> ·{" "}<a href={`/configurateurs/${s.configurateurId}`} className="hover:underline">ouvrir l&apos;éditeur</a></>}
            </span>
          </li>
        ))}
      </ul>
      {peutModifier && <Chantier3dProjet projectId={projectId} configurateurId={liste[0].configurateurId} />}
    </div>
  );
}
