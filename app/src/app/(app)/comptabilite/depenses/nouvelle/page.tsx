import { requireFinance } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getAccountingOptions } from "../../actions";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { ExpenseForm } from "../expense-form";

export default async function NouvelleDepensePage() {
  await requireFinance();
  const options = await getAccountingOptions();
  return (
    <div>
      <PageHeader title="Comptabilité" description="Nouvelle dépense" />
      <ComptabiliteNav />
      <ExpenseForm options={options} />
    </div>
  );
}
