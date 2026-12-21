import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { entreeLisible } from "@/lib/sst/registre";
import { peutModifier } from "@/lib/sst/regles";
import { donneesFormulaire, valeursDepuisEntree } from "@/lib/sst/valeurs";
import { FormulaireSst } from "../../formulaire";

export const dynamic = "force-dynamic";
export const metadata = { title: "Modifier l'entrée" };

/** Modification d'une entrée NON signée (signée : retour à la fiche, correction par note). */
export default async function PageModifierSst({ params }: { params: { id: string } }) {
  const user = await requireUser();
  const e = await entreeLisible(user, params.id);
  if (!e) notFound();
  if (!peutModifier(e)) redirect(`/m/sst/${e.id}`);
  const donnees = await donneesFormulaire(user);
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <div className="flex items-center gap-2">
        <Link href={`/m/sst/${e.id}`} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-muted" aria-label="Retour">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-lg font-semibold">Modifier, n° {e.numero}</h1>
      </div>
      <FormulaireSst id={e.id} initial={valeursDepuisEntree(e, user)} {...donnees} />
    </div>
  );
}
