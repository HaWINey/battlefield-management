import Link from "next/link";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { PageHeader } from "@/components/page-header";
import { VerificationsManquantes } from "@/components/flotte/verifications-manquantes";
import { FormReglagesInspection } from "./form";

/** Réglages de la vérification hebdomadaire des camions (étape b, 2026-12-11) : ADMIN / SUPERADMIN. */
export default async function ReglagesInspectionPage() {
  await requireRole("ADMIN");
  const reglages = await lireReglagesFlotte(await getOrgId());
  return (
    <div className="space-y-6">
      <PageHeader
        title="Vérification hebdomadaire des camions"
        description="Les points que l'employé vérifie chaque semaine sur son téléphone, et le moment du texto de rappel à son conducteur habituel."
      >
        <Link href="/equipe" className="text-sm underline">Retour à l&apos;équipe</Link>
      </PageHeader>
      <VerificationsManquantes toujours />
      <FormReglagesInspection gabarit={reglages.gabaritInspection} rappel={reglages.rappelInspection} />
    </div>
  );
}
