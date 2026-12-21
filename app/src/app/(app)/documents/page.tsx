import { EQUIPE } from "@/lib/equipe";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";
import { membreDe } from "@/lib/organisation/membres";
import { requireUser } from "@/lib/session";
import { lireEmplacement } from "@/lib/fichiers/emplacements";
import { AccesRefuse, arbreLateral, vueEmplacement } from "@/lib/fichiers/explorateur";
import { Navigateur } from "./navigateur";

export const dynamic = "force-dynamic";

/**
 * Fichiers — navigateur façon explorateur : Clients › Nom › Soumissions / Photos…, Prospects,
 * dossiers libres, Non classés, recherche. L'emplacement est dans l'adresse (`?l=…&q=…`) :
 * Précédent / Suivant du navigateur et le rechargement fonctionnent.
 */
export default async function DocumentsPage({ searchParams }: { searchParams?: { l?: string; q?: string } }) {
  const user = await requireUser();
  const emplacement = lireEmplacement(searchParams?.l);
  const recherche = (searchParams?.q ?? "").slice(0, 80);
  let vue;
  try {
    vue = await vueEmplacement(user, emplacement, recherche);
  } catch (e) {
    if (e instanceof AccesRefuse) notFound();
    throw e;
  }
  const [arbre, utilisateurs] = await Promise.all([
    arbreLateral(user),
    prisma.user.findMany({ where: { active: true, ...EQUIPE, ...membreDe(await getOrgId()), id: { not: user.id } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="-mx-4 -mt-4 flex h-[calc(100dvh-9.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col p-1 md:-m-6 md:h-dvh md:p-2">
      <h1 className="sr-only">Fichiers</h1>
      <div className="min-h-0 flex-1">
        <Navigateur key={`${vue.cle}|${recherche}`} vue={vue} recherche={recherche} arbre={arbre} utilisateurs={utilisateurs} />
      </div>
    </div>
  );
}
