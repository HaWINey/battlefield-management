import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireFinance } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getAccountingOptions } from "../../../actions";
import { BillForm } from "../../bill-form";

export default async function ModifierBillPage({ params }: { params: { id: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId());
  const b = await db.bill.findUnique({
    where: { id: params.id },
    include: { lignes: { orderBy: { ordre: "asc" } } },
  });
  if (!b) notFound();
  // Seuls les brouillons se modifient — le reste passe par la contrepassation.
  if (b.statut !== "BROUILLON") redirect(`/comptabilite/fournisseurs/${b.id}`);

  const options = await getAccountingOptions();

  return (
    <div>
      <PageHeader title={`Modifier ${b.numero}`} description="Facture fournisseur en brouillon" />
      <BillForm
        options={options}
        bill={{
          id: b.id,
          numero: b.numero,
          vendorId: b.vendorId,
          projectId: b.projectId ?? "",
          numeroFournisseur: b.numeroFournisseur ?? "",
          dateEcheance: b.dateEcheance ? b.dateEcheance.toISOString().slice(0, 10) : "",
          lignes: b.lignes.map((l) => ({
            description: l.description,
            quantite: Number(l.quantite),
            prixUnitaire: Number(l.prixUnitaire),
            compteId: l.compteId,
            taxCodeId: l.taxCodeId ?? "",
            projectId: l.projectId ?? "",
          })),
        }}
      />
    </div>
  );
}
