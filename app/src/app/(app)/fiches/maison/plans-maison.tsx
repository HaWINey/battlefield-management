import Link from "next/link";
import { Home } from "lucide-react";
import { formatDate } from "@/lib/utils";
import { listerPlansMaison } from "@/lib/fiches/maison/donnees";

/**
 * Plans de maison d'un client, d'un lead ou d'un projet (composant serveur), à poser sous la liste des
 * fiches (fiches-carte.tsx). Rien n'est affiché s'il n'y en a aucun.
 */
export async function PlansMaison({ clientId, leadId, projectId }: { clientId?: string; leadId?: string; projectId?: string }) {
  const plans = await listerPlansMaison({ clientId, leadId, projectId });
  if (!plans.length) return null;
  return (
    <ul className="mt-2 divide-y border-t" data-plans-maison>
      {plans.map((p) => (
        <li key={p.id}>
          <Link href={`/fiches/maison/${p.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-primary">
            <span className="flex items-center gap-2"><Home className="h-4 w-4 text-primary" /><span className="font-medium">{p.nom}</span><span className="text-muted-foreground"> · plan de maison</span></span>
            <span className="text-xs tabular-nums text-muted-foreground">{p.nbPieces} pièce{p.nbPieces > 1 ? "s" : ""} · {formatDate(p.updatedAt)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
