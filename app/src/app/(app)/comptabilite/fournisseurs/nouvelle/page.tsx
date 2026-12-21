import { requireFinance } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getAccountingOptions } from "../../actions";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { BillForm } from "../bill-form";

export default async function NouvelleBillPage() {
  await requireFinance();
  const options = await getAccountingOptions();
  return (
    <div>
      <PageHeader title="Comptabilité" description="Nouvelle facture fournisseur" />
      <ComptabiliteNav />
      <BillForm options={options} />
    </div>
  );
}
