import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { lireAccident } from "@/lib/flotte/accident";
import { PageHeader } from "@/components/page-header";
import { LIBELLE_STATUT_ACCIDENT, RapportLecture } from "@/app/(app)/m/sst/accident/rapport-lecture";
import { BoutonTraiter } from "./bouton-traiter";

export const dynamic = "force-dynamic";
export const metadata = { title: "Accident de véhicule" };

/** Bureau : un rapport d'accident de véhicule au complet (photos comprises), et « Marquer traité ». */
export default async function AccidentBureau({ params }: { params: { id: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const a = await lireAccident(user, params.id);
  if (!a) notFound();
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Accident de véhicule${a.camion ? `, camion ${a.camion}` : ""}`}
        description={<><Link href="/sante-securite/accidents" className="underline">Tous les accidents</Link> · {LIBELLE_STATUT_ACCIDENT[a.statut] ?? a.statut}</>}
      >
        {a.statut === "SOUMIS" && <BoutonTraiter id={a.id} />}
      </PageHeader>
      {a.statut === "BROUILLON" && (
        <p className="rounded-md border border-warning-bord bg-warning-doux p-3 text-sm text-warning">Brouillon : l&apos;employé n&apos;a pas encore signé ni soumis ce rapport.</p>
      )}
      <div className="max-w-3xl">
        <RapportLecture a={a} />
      </div>
    </div>
  );
}
