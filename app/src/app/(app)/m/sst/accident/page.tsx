import Link from "next/link";
import { Plus } from "lucide-react";
import { requireRole } from "@/lib/session";
import { listerAccidents } from "@/lib/flotte/accident";
import { libelleCamion } from "@/lib/flotte/accident-regles";
import { Badge } from "@/components/ui/badge";
import { LIBELLE_STATUT_ACCIDENT } from "./rapport-lecture";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mes rapports d'accident" };

const VARIANTE = { BROUILLON: "warning-doux", SOUMIS: "info-doux", TRAITE: "success-doux" } as const;
const jour = (d: Date | null) => (d ? new Date(d).toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "Date non précisée");

/** Mes rapports d'accident de véhicule (téléphone) : les brouillons à finir d'abord. */
export default async function MesAccidents() {
  const user = await requireRole("ADMIN", "OFFICE", "FIELD");
  // Ici, même un responsable ne voit que les siens (le bureau a /sante-securite/accidents).
  const liste = (await listerAccidents(user, { take: 100 })).filter((a) => a.creeParId === user.id || a.conducteurId === user.id);
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <h1 className="text-xl font-semibold">Mes rapports d&apos;accident</h1>
      <Link href="/m/sst/accident/nouveau" className="flex min-h-12 items-center justify-center gap-2 rounded-md bg-primary px-3 text-base font-medium text-primary-foreground">
        <Plus className="h-4 w-4" /> Nouveau rapport d&apos;accident de véhicule
      </Link>
      {liste.length === 0 ? (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucun rapport.</p>
      ) : (
        <ul className="space-y-2">
          {liste.map((a) => (
            <li key={a.id}>
              <Link href={`/m/sst/accident/${a.id}`} className="block rounded-lg border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{jour(a.date)}</span>
                  <Badge variant={VARIANTE[a.statut]}>{LIBELLE_STATUT_ACCIDENT[a.statut]}</Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{[libelleCamion(a.vehicle), a.lieu].filter(Boolean).join(", ") || "À compléter"}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
