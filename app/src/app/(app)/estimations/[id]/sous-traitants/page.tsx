import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { ErreurPrixProjet, preparerDemandesPrix } from "@/lib/sous-traitants/prix-projet";
import { PanneauPrixSousTraitants } from "./panneau";

export const dynamic = "force-dynamic";

/** Demande de prix d'UN projet aux sous-traitants (parcours matériaux, lot 4) — depuis l'éditeur d'estimation. */
export default async function PrixSousTraitantsPage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const prep = await preparerDemandesPrix(params.id).catch((e) => {
    if (e instanceof ErreurPrixProjet) notFound();
    throw e;
  });
  return (
    <div className="space-y-4">
      <Link href={`/estimations/${params.id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {prep.titre}</Link>
      <PageHeader title="Prix des sous-traitants" description="Demander un prix pour CE projet, par spécialité : le sous-traitant voit le secteur, les photos, les mesures et le devis, jamais les infos du client." />
      <PanneauPrixSousTraitants prep={prep} />
    </div>
  );
}
