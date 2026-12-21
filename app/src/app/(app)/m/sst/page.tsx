import Link from "next/link";
import { CarFront, ChevronRight, Plus, Siren } from "lucide-react";
import { requireUser } from "@/lib/session";
import { mesEntrees, dateLisible } from "@/lib/sst/lecture";
import { LIBELLE_TYPE_SST, estAccidentGrave, estResponsableSst, type TypeSst } from "@/lib/sst/regles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Santé-sécurité" };

/** Registre de santé-sécurité sur le téléphone : mes entrées, déclarer, accident de véhicule, urgence. */
export default async function PageSst() {
  const user = await requireUser();
  const entrees = await mesEntrees(user);
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 pb-24">
      <h1 className="text-xl font-semibold">Santé-sécurité</h1>
      <div className="grid gap-3">
        <Link href="/m/sst/nouveau" className="flex h-16 items-center justify-center gap-3 rounded-2xl bg-primary text-lg font-semibold text-primary-foreground">
          <Plus className="h-6 w-6" aria-hidden /> Déclarer un événement
        </Link>
        <div className="grid grid-cols-2 gap-3">
          <Link href="/m/sst/accident" className="flex h-16 items-center justify-center gap-2 rounded-2xl border-2 text-base font-medium">
            <CarFront className="h-5 w-5" aria-hidden /> Accident de véhicule
          </Link>
          <Link href="/m/urgence" className="flex h-16 items-center justify-center gap-2 rounded-2xl border-2 border-destructive/50 text-base font-medium text-destructive">
            <Siren className="h-5 w-5" aria-hidden /> En cas d'urgence
          </Link>
        </div>
        {estResponsableSst(user.role) ? (
          <Link href="/sante-securite" className="text-center text-sm text-muted-foreground underline">Registre complet (bureau)</Link>
        ) : null}
      </div>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Mes entrées</h2>
        {entrees.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune entrée. Même un petit incident ou un premier soin s'inscrit au registre.</p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {entrees.map((e) => (
              <li key={e.id}>
                <Link href={`/m/sst/${e.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      N° {e.numero} · {LIBELLE_TYPE_SST[e.type as TypeSst] ?? e.type}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {dateLisible(e.date)} · {e.travailleurNom}
                      {estAccidentGrave(e.casGraves) ? " · grave" : ""}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${e.signedAt ? "bg-muted text-muted-foreground" : "bg-warning/10 text-warning"}`}>
                    {e.signedAt ? "Signée" : "À signer"}
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
