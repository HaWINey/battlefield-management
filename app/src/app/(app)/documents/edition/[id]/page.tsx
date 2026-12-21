import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { ErreurEdition, lireDocument } from "@/lib/fichiers/edition";
import { Editeur } from "./editeur";

export const dynamic = "force-dynamic";

/** Éditeur d'un document créé dans le CRM (texte .md ou tableau .csv), sauvegarde automatique. */
export default async function EditionPage({ params, searchParams }: { params: { id: string }; searchParams?: { retour?: string } }) {
  const user = await requireUser();
  let lu;
  try {
    lu = await lireDocument(user, params.id);
  } catch (e) {
    if (e instanceof ErreurEdition) notFound();
    throw e;
  }
  // Retour : seulement une adresse du navigateur de fichiers (jamais un lien externe).
  const retour = searchParams?.retour?.startsWith("/documents") && !searchParams.retour.startsWith("//") ? searchParams.retour : "/documents";
  return (
    <div className="-mx-4 -mt-4 flex h-[calc(100dvh-9.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col p-1 md:-m-6 md:h-dvh md:p-2">
      <Editeur id={lu.doc.id} nom={lu.doc.nom} genre={lu.genre} contenu={lu.contenu} version={lu.version} retour={retour} />
    </div>
  );
}
