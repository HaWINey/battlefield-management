import { requireRole } from "@/lib/session";
import { getLeadsForSelect } from "@/lib/queries";
import { listerModeles } from "@/lib/modeles-rendu";
import { etatBudgetRendus } from "@/lib/rendu-budget";
import { PageHeader } from "@/components/page-header";
import { RenduForm } from "./rendu-form";

export const dynamic = "force-dynamic";

export default async function RendusPage() {
  const user = await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  // Solde OpenRouter = information financière d'un tiers : SUPERADMIN/ADMIN seulement.
  const voirSolde = user.role === "SUPERADMIN" || user.role === "ADMIN";
  const [leads, budget] = await Promise.all([getLeadsForSelect(), etatBudgetRendus(voirSolde)]);
  const modeles = listerModeles();
  return (
    <div>
      <PageHeader
        title="Rendus IA"
        description="Prends une photo d'une pièce (cuisine, salle de bain…) et génère un rendu réaliste par IA selon tes critères, à présenter au client."
      />
      <RenduForm leads={leads} modeles={modeles} budget={budget} />
    </div>
  );
}
