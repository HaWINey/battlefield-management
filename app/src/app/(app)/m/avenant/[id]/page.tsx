import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { canEditFinance, requireUser } from "@/lib/session";
import { can, filtreProjetsVisibles } from "@/lib/securite/permissions";
import { prismaOrg } from "@/lib/organisation/db";
import { avenantPourSignatureSurPlace } from "@/lib/projects/avenant-client";
import { signProjectToken } from "@/lib/public-link";
import { getIdentite } from "@/lib/organisation/parametres";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { AvenantsClient } from "@/components/client-projet/avenants-client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Avenant à signer" };

/**
 * L6-06 — l'avenant signé SUR PLACE : l'équipe tend son téléphone au client, qui lit la description, le montant (avant
 * taxes, taxes, total) et les jours ajoutés, puis signe ou refuse. Même composant et même route publique que la page de
 * suivi (jeton du projet, réservation atomique, texto sans montant à l'équipe). Rôles des finances seulement : le terrain
 * ne voit pas les montants. L'avenant doit avoir été présenté (« Faire signer sur place », statut ENVOYE). Rien n'est envoyé.
 */
export default async function PageAvenantSurPlace({ params }: { params: { id: string } }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets") || !canEditFinance(user.role)) notFound();
  const av = await avenantPourSignatureSurPlace(params.id);
  if (!av) notFound();
  const { db } = await prismaOrg();
  const visible = await db.project.findFirst({ where: { id: av.projectId, ...filtreProjetsVisibles(user) }, select: { id: true } });
  if (!visible) notFound();
  const identite = await getIdentite();
  const base = `/api/public/suivi/${encodeURIComponent(av.projectId)}/${encodeURIComponent(signProjectToken(av.projectId))}/avenant`;
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-3 pb-24 pt-3">
      <div className="flex items-center gap-2">
        <Link href={`/m/rapport/${av.projectId}`} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-muted" aria-label="Retour au chantier">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold leading-tight">Modification à approuver</h1>
          <p className="truncate text-sm text-muted-foreground">{av.nomProjet}</p>
        </div>
      </div>
      {av.aSigner || av.vue.etat === "signe" ? (
        <AvenantsClient avenants={[av.vue]} base={base} entreprise={identite.nom} telephone={telephoneSoumission(identite)} />
      ) : (
        <p className="rounded-md border bg-muted px-3 py-3 text-sm">
          {av.vue.etat === "refuse" ? "Cet avenant a été refusé par le client." : "Cet avenant n'est pas encore présenté au client : reviens au chantier et touche « Faire signer sur place »."}
        </p>
      )}
      <Link href={`/m/rapport/${av.projectId}`} className="flex min-h-12 items-center justify-center rounded-md border text-base font-medium hover:bg-muted">
        Retour au chantier
      </Link>
    </div>
  );
}
