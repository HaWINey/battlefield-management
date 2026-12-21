import { notFound } from "next/navigation";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/session";
import { getClientsForSelect, getLeadsForSelect, getProjectsForSelect } from "@/lib/queries";
import { PageHeader } from "@/components/page-header";
import { QuoteEditor } from "../../quote-editor";
import { libelleDevis } from "@/lib/devis-titre";

export default async function ModifierDevisPage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");

  const [quote, clients, leads, projects] = await Promise.all([
    (await prismaOrg()).db.quote.findUnique({
      where: { id: params.id },
      include: {
        lignes: { orderBy: { ordre: "asc" } },
        lead: { select: { title: true } },
        client: { select: { name: true } },
      },
    }),
    getClientsForSelect(),
    getLeadsForSelect(),
    getProjectsForSelect(),
  ]);
  if (!quote) notFound();

  return (
    <div>
      <PageHeader title={`Modifier ${libelleDevis(quote.numero, quote.titre)}`}>
        {!quote.signedAt && (
          <Link href={`/devis/${quote.id}/modifier-ia`}>
            <Button variant="outline" size="sm">
              <Sparkles className="h-4 w-4" /> Modifier avec l&apos;IA
            </Button>
          </Link>
        )}
      </PageHeader>
      <QuoteEditor
        clients={clients}
        leads={leads}
        projects={projects}
        initial={{
          id: quote.id,
          clientId: quote.clientId,
          leadId: quote.leadId,
          projectId: quote.projectId,
          status: quote.status,
          dateValidite: quote.dateValidite ? quote.dateValidite.toISOString() : null,
          notes: quote.notes,
          leadTitre: quote.lead?.title ?? null,
          clientNom: quote.client?.name ?? null,
          lines: quote.lignes.map((l) => ({
            description: l.description,
            quantite: Number(l.quantite),
            prixUnitaire: Number(l.prixUnitaire),
          })),
        }}
      />
    </div>
  );
}
