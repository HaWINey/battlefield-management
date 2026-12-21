import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { donneesFormulaire, valeursDepuisAccident, valeursVides } from "@/lib/sst/valeurs";
import { FormulaireSst } from "../formulaire";

export const dynamic = "force-dynamic";
export const metadata = { title: "Déclarer un événement" };

/** Nouvelle entrée au registre ; ?accidentId= préremplit depuis un accident de véhicule. */
export default async function PageNouveauSst({ searchParams }: { searchParams: { accidentId?: string } }) {
  const user = await requireUser();
  const [donnees, initial] = await Promise.all([
    donneesFormulaire(user),
    searchParams.accidentId ? valeursDepuisAccident(user, searchParams.accidentId) : Promise.resolve(valeursVides()),
  ]);
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <div className="flex items-center gap-2">
        <Link href="/m/sst" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-muted" aria-label="Retour">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-lg font-semibold">Déclarer un événement</h1>
      </div>
      <FormulaireSst initial={initial} {...donnees} />
    </div>
  );
}
