import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { can, filtreProjetsVisibles } from "@/lib/securite/permissions";
import { prismaOrg } from "@/lib/organisation/db";
import { DeficiencesProjet } from "@/components/terrain/projet-terrain";

export const dynamic = "force-dynamic";
export const metadata = { title: "Retouches avant la remise" };

/** Lot 6 — déficiences d'un chantier, grosses cibles tactiles (téléphone). Projet visible seulement. */
export default async function PageDeficiences({ params }: { params: { projectId: string } }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets")) notFound();
  const { db } = await prismaOrg();
  const projet = await db.project.findFirst({ where: { id: params.projectId, ...filtreProjetsVisibles(user) }, select: { id: true, name: true } });
  if (!projet) notFound();
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <div className="flex items-center gap-2">
        <Link href={`/m/rapport/${projet.id}`} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-muted" aria-label="Retour au rapport">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="truncate text-lg font-semibold leading-tight">{projet.name}</h1>
      </div>
      <DeficiencesProjet projectId={projet.id} grand />
    </div>
  );
}
