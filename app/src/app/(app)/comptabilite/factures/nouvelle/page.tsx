import { requireFinance } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getAccountingOptions } from "../../actions";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { InvoiceForm } from "../invoice-form";

export default async function NouvelleFacturePage({
  searchParams,
}: {
  searchParams?: { clientId?: string; projectId?: string };
}) {
  await requireFinance();
  const options = await getAccountingOptions();
  return (
    <div>
      <PageHeader title="Comptabilité" description="Nouvelle facture client" />
      <ComptabiliteNav />
      <InvoiceForm
        options={options}
        defaultClientId={searchParams?.clientId}
        defaultProjectId={searchParams?.projectId}
      />
    </div>
  );
}
