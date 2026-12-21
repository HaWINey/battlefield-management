import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { requireUser } from "@/lib/session";
import { estResponsableFlotte } from "@/lib/flotte/acces";
import { accidentsOuverts } from "@/lib/flotte/accident";
import { libelleCamion } from "@/lib/flotte/accident-regles";
import { formatDateTime } from "@/lib/utils";

/**
 * Bureau (étape c, 2026-12-11) : rapports d'accident de véhicule SOUMIS, pas encore traités. Composant serveur ; rien
 * pour un rôle qui n'est pas responsable, ni quand il n'y a rien à traiter. Lien vers /sante-securite/accidents.
 */
export async function AccidentsOuverts() {
  const user = await requireUser();
  if (!estResponsableFlotte(user.role)) return null;
  const liste = await accidentsOuverts();
  if (!liste.length) return null;
  return (
    <section className="rounded-lg border border-warning-bord bg-warning-doux p-4">
      <div className="mb-2 flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 text-warning" />
        <h2 className="text-sm font-semibold text-warning">
          {liste.length === 1 ? "1 accident de véhicule à traiter" : `${liste.length} accidents de véhicule à traiter`}
        </h2>
        <Link href="/sante-securite/accidents" className="ml-auto text-xs underline">Tout voir</Link>
      </div>
      <ul className="space-y-1">
        {liste.slice(0, 8).map((a) => (
          <li key={a.id}>
            <Link href={`/sante-securite/accidents/${a.id}`} className="flex flex-wrap items-baseline gap-x-2 rounded-md px-2 py-1.5 text-sm hover:bg-background/60">
              <span className="font-medium">{libelleCamion(a.vehicle) ?? "Camion non précisé"}</span>
              <span className="text-muted-foreground">{[a.conducteurNom, a.lieu].filter(Boolean).join(", ")}</span>
              {a.blesses && <span className="text-xs font-medium text-destructive">Blessés</span>}
              <span className="ml-auto text-xs text-muted-foreground">Soumis {formatDateTime(a.soumisLe)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
