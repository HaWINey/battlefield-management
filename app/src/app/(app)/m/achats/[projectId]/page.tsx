import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { can, filtreProjetsVisibles } from "@/lib/securite/permissions";
import { prismaOrg } from "@/lib/organisation/db";
import { demarrageActif } from "@/lib/projects/sans-soumission";
import { listeAchats } from "@/lib/projects/lecture";
import { VueMagasin } from "@/components/demarrage-projet/vue-magasin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liste d'achat — magasin" };

/**
 * Module 16 — vue magasin de la liste d'achat d'un projet : téléphone d'abord, utilisable d'une main (un toucher = acheté
 * / reçu). Sans bandeau de page. Projet visible seulement (chargé de projet : ses projets) ; le terrain la voit en lecture.
 */
export default async function PageMagasin({ params }: { params: { projectId: string } }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets") || !(await demarrageActif())) notFound();
  const { db } = await prismaOrg();
  const projet = await db.project.findFirst({ where: { id: params.projectId, ...filtreProjetsVisibles(user) }, select: { id: true, name: true, address: true, city: true } });
  if (!projet) notFound();
  const lignes = (await listeAchats({ projectId: projet.id })).filter((l) => l.statut !== "ANNULE");
  return (
    <div className="mx-auto w-full max-w-xl pb-24">
      <div className="mb-3 flex items-center gap-2">
        <Link href={`/projets/${projet.id}?onglet=achats`} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-muted" aria-label="Retour au projet">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold leading-tight">{projet.name}</h1>
          {(projet.address || projet.city) && <p className="truncate text-xs text-muted-foreground">{[projet.address, projet.city].filter(Boolean).join(", ")}</p>}
        </div>
      </div>
      <VueMagasin
        lignes={lignes.map((l) => ({ id: l.id, description: l.description, quantite: l.quantite, unite: l.unite, vendorId: l.vendorId, fournisseur: l.fournisseur, dateRequise: l.dateRequise, mode: l.mode, statut: l.statut, note: l.note, enRetard: l.enRetard }))}
        peutModifier={can(user, "ecrire", "projets")}
      />
    </div>
  );
}
