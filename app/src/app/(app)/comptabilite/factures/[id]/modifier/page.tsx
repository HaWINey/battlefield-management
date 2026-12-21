import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireFinance } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getAccountingOptions } from "../../../actions";
import { InvoiceForm } from "../../invoice-form";

export default async function ModifierFacturePage({ params }: { params: { id: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId());
  const f = await db.invoice.findUnique({
    where: { id: params.id },
    include: { lignes: { orderBy: { ordre: "asc" } } },
  });
  if (!f) notFound();
  // Seuls les brouillons se modifient — le reste passe par la contrepassation.
  if (f.statut !== "BROUILLON") redirect(`/comptabilite/factures/${f.id}`);

  const options = await getAccountingOptions();

  return (
    <div>
      <PageHeader title={`Modifier ${f.numero}`} description="Facture en brouillon" />
      <InvoiceForm
        options={options}
        invoice={{
          id: f.id,
          numero: f.numero,
          clientId: f.clientId,
          projectId: f.projectId ?? "",
          dateEcheance: f.dateEcheance ? f.dateEcheance.toISOString().slice(0, 10) : "",
          lignes: f.lignes.map((l) => ({
            description: l.description,
            quantite: Number(l.quantite),
            prixUnitaire: Number(l.prixUnitaire),
            compteId: l.compteProduitId,
            taxCodeId: l.taxCodeId ?? "",
            projectId: l.projectId ?? "",
          })),
        }}
      />
    </div>
  );
}
