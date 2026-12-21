import { ignorerErreur } from "@/lib/journal";
import { santesProjets } from "@/lib/projects/sante";
import { cn } from "@/lib/utils";
import { PastilleSante, PrevisionFinChantier } from "./pastille-sante";

/**
 * Fiche du projet : santé (niveau et raisons) et prévision de fin. Composant SERVEUR ; rien n'est rendu pour un projet
 * qui n'est pas actif (planifié ou en cours, non archivé). Aucun montant.
 */
export async function SanteDuProjet({ projectId }: { projectId: string }) {
  const s = (await santesProjets([projectId]).catch((e: unknown) => { ignorerErreur("projets")(e); return null; }))?.get(projectId);
  if (!s) return null;
  return (
    <div className="rounded-lg border bg-card p-4" data-sante-projet={s.niveau}>
      <div className="flex items-center gap-2">
        <PastilleSante niveau={s.niveau} />
        <p className="text-sm font-semibold">{s.niveau === "vert" ? "Santé : tout va bien" : s.niveau === "jaune" ? "Santé : à surveiller" : "Santé : en difficulté"}</p>
      </div>
      {s.details.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm">
          {s.details.map((d) => (
            <li key={d.code} className={cn(d.niveau === "rouge" ? "text-destructive" : "text-warning")}>• {d.texte}</li>
          ))}
        </ul>
      )}
      {(s.status === "EN_COURS" || s.prevision) &&<div className="mt-3 border-t pt-3"><PrevisionFinChantier prevision={s.prevision} /></div>}
    </div>
  );
}
