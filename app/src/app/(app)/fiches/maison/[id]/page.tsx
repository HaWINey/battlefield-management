import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/session";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { PageHeader } from "@/components/page-header";
import { ConfirmDeleteButton } from "@/components/confirm-delete-button";
import { chargerPlanMaison, fichesCandidates, listerGabaritsPiece } from "@/lib/fiches/maison/donnees";
import { supprimerPlanMaison } from "../../maison-actions";
import { EditeurPlanMaison } from "./editeur";

export const dynamic = "force-dynamic";

/** Plan de maison : les pièces d'un client assemblées en plans d'étage (plan mesures-reekon, § 8). */
export default async function PlanMaisonPage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  await exigerFonctionActive("fiches");
  const plan = await chargerPlanMaison(params.id);
  if (!plan) notFound();
  const [candidates, gabarits] = await Promise.all([fichesCandidates(plan), listerGabaritsPiece()]);

  const retour = plan.projectId ? { href: `/projets/${plan.projectId}`, label: plan.projetNom ?? "Projet" }
    : plan.leadId ? { href: `/leads/${plan.leadId}`, label: plan.leadTitre ?? "Lead" }
    : plan.clientId ? { href: `/clients/${plan.clientId}`, label: plan.clientNom ?? "Client" } : null;

  return (
    <div className="space-y-4">
      {retour && (
        <Link href={retour.href} className="inline-flex min-h-14 items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
          <ArrowLeft className="h-4 w-4" /> {retour.label}
        </Link>
      )}
      <PageHeader
        className="print:hidden"
        title={`${plan.nom} — plan de maison`}
        description={[
          plan.clientNom && `Client : ${plan.clientNom}`,
          plan.leadTitre && `Lead : ${plan.leadTitre}`,
          plan.projetNom && `Projet : ${plan.projetNom}`,
          `${plan.pieces.length} pièce${plan.pieces.length > 1 ? "s" : ""} · ${plan.etages.length} étage${plan.etages.length > 1 ? "s" : ""}`,
        ].filter(Boolean).join(" · ")}
      >
        <ConfirmDeleteButton
          action={supprimerPlanMaison.bind(null, plan.id)}
          redirectTo={retour?.href ?? "/dashboard"}
          label="Supprimer le plan"
          description="Le plan de maison sera supprimé. Les fiches de mesures des pièces restent intactes."
        />
      </PageHeader>
      <EditeurPlanMaison
        plan={{ id: plan.id, nom: plan.nom, nordDeg: plan.nordDeg, etages: plan.etages, pieces: plan.pieces }}
        candidates={candidates}
        gabarits={gabarits.map((g) => ({ id: g.id, nom: g.nom, type: g.type, nbMurs: g.nbMurs }))}
      />
    </div>
  );
}
