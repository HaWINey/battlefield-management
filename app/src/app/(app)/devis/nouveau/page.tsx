import { requireRole } from "@/lib/session";
import { getClientsForSelect, getLeadsForSelect, getProjectsForSelect } from "@/lib/queries";
import { PageHeader } from "@/components/page-header";
import { QuoteEditor } from "../quote-editor";

export default async function NouveauDevisPage({
  searchParams,
}: {
  searchParams: { clientId?: string; leadId?: string; projectId?: string };
}) {
  await requireRole("ADMIN", "OFFICE");
  const [clients, leads, projects] = await Promise.all([
    getClientsForSelect(),
    getLeadsForSelect(),
    getProjectsForSelect(),
  ]);

  return (
    <div>
      <PageHeader title="Nouveau devis" description="Créer une soumission" />
      <QuoteEditor
        clients={clients}
        leads={leads}
        projects={projects}
        defaultClientId={searchParams.clientId}
        defaultLeadId={searchParams.leadId}
        defaultProjectId={searchParams.projectId}
      />
    </div>
  );
}
