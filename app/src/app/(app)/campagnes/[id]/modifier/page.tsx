import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { PageHeader } from "@/components/page-header";
import { CampagneEditForm } from "../campagne-edit-form";
import { getIdentite } from "@/lib/organisation/parametres";

export default async function ModifierCampagnePage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const c = await (await prismaOrg()).db.campagne.findUnique({ where: { id: params.id } });
  if (!c) notFound();
  // Seul un brouillon se modifie ; sinon on renvoie à la fiche.
  if (c.statut !== "BROUILLON") redirect(`/campagnes/${c.id}`);

  return (
    <div>
      <PageHeader title="Modifier la campagne" description={c.nom} />
      <CampagneEditForm
        nomEntreprise={(await getIdentite()).nom}
        campagne={{
          id: c.id,
          nom: c.nom,
          objectif: c.objectif ?? "",
          sujet: c.sujet,
          corps: c.corps,
          estHtml: c.estHtml,
          relanceJours: c.relanceJours,
          relanceSujet: c.relanceSujet ?? "",
          relanceCorps: c.relanceCorps ?? "",
        }}
      />
    </div>
  );
}
