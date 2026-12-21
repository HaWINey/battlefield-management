import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireFinance } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getAccountingOptions } from "../../../actions";
import { ExpenseEditForm } from "./expense-edit-form";

export default async function ModifierDepensePage({ params }: { params: { id: string } }) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId());
  const d = await db.expense.findUnique({ where: { id: params.id } });
  if (!d) notFound();

  const options = await getAccountingOptions();

  return (
    <div>
      <PageHeader title={`Modifier ${d.numero}`} description="Correction par contrepassation" />
      <ExpenseEditForm
        options={options}
        expense={{
          id: d.id,
          numero: d.numero,
          date: d.date.toISOString().slice(0, 10),
          vendorId: d.vendorId ?? "",
          compteId: d.compteId,
          montant: Number(d.montant),
          tps: Number(d.tps),
          tvq: Number(d.tvq),
          compteBanqueId: d.compteBanqueId,
          projectId: d.projectId ?? "",
          note: d.note ?? "",
        }}
      />
    </div>
  );
}
