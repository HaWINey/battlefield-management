import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { camionsChoisissables, donneesDe, lireAccident } from "@/lib/flotte/accident";
import { libelleCamion, peutModifierAccident } from "@/lib/flotte/accident-regles";
import { FormulaireAccident } from "../formulaire";
import { LIBELLE_STATUT_ACCIDENT, RapportLecture } from "../rapport-lecture";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rapport d'accident de véhicule" };

/** Un rapport d'accident (téléphone) : brouillon = formulaire à continuer ; soumis = lecture, et « Inscrire au registre » s'il y a des blessés. */
export default async function Accident({ params }: { params: { id: string } }) {
  const user = await requireRole("ADMIN", "OFFICE", "FIELD");
  const a = await lireAccident(user, params.id);
  if (!a) notFound();
  if (peutModifierAccident(user, a)) {
    const camions = await camionsChoisissables();
    return (
      <FormulaireAccident
        id={a.id}
        donnees={donneesDe(a)}
        camions={camions.map((c) => ({ id: c.id, libelle: libelleCamion(c) ?? c.nom }))}
        nomUtilisateur={user.name ?? user.email ?? ""}
      />
    );
  }
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <div>
        <Link href="/m/sst/accident" className="text-sm text-muted-foreground">Mes rapports d&apos;accident</Link>
        <h1 className="text-xl font-semibold">Rapport d&apos;accident</h1>
        <p className="text-sm text-muted-foreground">{LIBELLE_STATUT_ACCIDENT[a.statut] ?? a.statut}{a.camion ? `, camion ${a.camion}` : ""}</p>
      </div>
      {a.blesses && a.statut !== "BROUILLON" && a.registre.length === 0 && (
        <Link href={`/m/sst/nouveau?accidentId=${encodeURIComponent(a.id)}`} className="flex min-h-12 items-center justify-center rounded-md bg-primary px-3 text-base font-medium text-primary-foreground">
          Inscrire au registre
        </Link>
      )}
      <RapportLecture a={a} />
    </div>
  );
}
