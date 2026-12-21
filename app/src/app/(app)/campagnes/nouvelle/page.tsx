import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { CampagneForm } from "../campagne-form";
import { getIdentite } from "@/lib/organisation/parametres";

export default async function NouvelleCampagnePage() {
  await requireRole("ADMIN", "OFFICE");
  const [specialitesRaw, typesRaw] = await Promise.all([
    (await prismaOrg()).db.sousTraitant.findMany({ select: { specialite: true }, distinct: ["specialite"], orderBy: { specialite: "asc" } }),
    (await prismaOrg()).db.referrer.findMany({ select: { type: true }, distinct: ["type"], orderBy: { type: "asc" } }),
  ]);
  const specialites = specialitesRaw.map((s) => s.specialite);
  const { nom: nomEntreprise } = await getIdentite();
  const typesReferenceurs = typesRaw.map((t) => t.type).filter(Boolean);

  return (
    <div>
      <PageHeader title="Nouvelle campagne" description="Courriel en masse avec relance automatique" />
      <CampagneForm specialites={specialites} typesReferenceurs={typesReferenceurs} nomEntreprise={nomEntreprise} />
    </div>
  );
}
