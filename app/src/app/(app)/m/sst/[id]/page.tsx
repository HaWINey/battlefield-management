import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { entreeComplete } from "@/lib/sst/lecture";
import { peutModifier } from "@/lib/sst/regles";
import { FicheSst } from "../fiche";
import { NoteCorrection, SignatureSst } from "../signature";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrée du registre" };

/** Lecture d'une entrée (le travailleur : les siennes seulement) + signature du travailleur. */
export default async function PageEntreeSst({ params }: { params: { id: string } }) {
  const user = await requireUser();
  const e = await entreeComplete(user, params.id);
  if (!e) notFound();
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <div className="flex items-center gap-2">
        <Link href="/m/sst" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-muted" aria-label="Retour">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-lg font-semibold">Registre, n° {e.numero}</h1>
      </div>
      <FicheSst e={e} projet={e.projet} notes={e.notes} noms={e.noms} />
      {peutModifier(e) ? (
        <>
          <Link href={`/m/sst/${e.id}/modifier`} className="flex h-12 items-center justify-center rounded-xl border-2 text-base font-medium">
            Modifier avant de signer
          </Link>
          <SignatureSst
            cible="entree"
            id={e.id}
            nomParDefaut={e.travailleurNom}
            texte="Le travailleur relit l'entrée et signe. Après la signature, l'entrée ne se modifie plus : une correction devient une note datée."
          />
        </>
      ) : (
        <section className="space-y-2">
          <h2 className="text-base font-semibold">Ajouter une correction</h2>
          <NoteCorrection id={e.id} />
        </section>
      )}
    </div>
  );
}
