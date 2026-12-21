import Link from "next/link";
import { redirect } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getLeadsForSoumission } from "./actions";
import { SoumissionIaForm } from "./ia-form";

export const dynamic = "force-dynamic";

export default async function SoumissionIaPage({
  searchParams,
}: {
  searchParams?: { leadId?: string; ancienne?: string };
}) {
  await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  const { nom: nomEntreprise, marque } = await getIdentite();
  const textosActifs = !!(await integrationDe(await getOrgId(), "twilio"));
  // Remplacée par l'estimateur V2 (L'admin, 2026-11-08 : « l'ancienne n'est plus bonne »). ?ancienne=1 garde l'accès au besoin.
  if (searchParams?.ancienne !== "1") redirect(`/estimations/nouvelle${searchParams?.leadId ? `?leadId=${encodeURIComponent(searchParams.leadId)}` : ""}`);
  let leads = await getLeadsForSoumission();

  // Arrivée depuis la fiche d'un lead (?leadId=…) : pré-sélectionner le lead et
  // pré-remplir la description avec ses infos client, même si son stage l'exclut
  // de la liste habituelle.
  let initialLeadId = "";
  let initialInput = "";
  if (searchParams?.leadId) {
    const lead = await (await prismaOrg()).db.lead.findUnique({
      where: { id: searchParams.leadId },
      include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } },
    });
    if (lead) {
      initialLeadId = lead.id;
      if (!leads.some((l) => l.id === lead.id)) {
        leads = [{ id: lead.id, title: lead.title }, ...leads];
      }
      const qd = (lead.qualificationData as Record<string, unknown> | null) ?? {};
      const contact = lead.contacts[0];
      initialInput = [
        `Client : ${lead.title}`,
        contact?.telephone || lead.phone ? `Téléphone : ${contact?.telephone ?? lead.phone}` : null,
        contact?.email ? `Courriel : ${contact.email}` : null,
        lead.address
          ? `Adresse : ${[lead.address, lead.city, lead.postalCode].filter(Boolean).join(", ")}`
          : null,
        typeof qd.type_projet === "string" && qd.type_projet ? `Type de projet : ${qd.type_projet}` : null,
        typeof qd.budget_approximatif === "string" && qd.budget_approximatif
          ? `Budget approximatif mentionné : ${qd.budget_approximatif}`
          : null,
        lead.description ? `\nDescription du projet :\n${lead.description}` : null,
      ]
        .filter(Boolean)
        .join("\n");
    }
  }

  return (
    <div>
      <PageHeader
        title="Soumission IA"
        description={`Colle ta grille Excel (ou décris le projet) — l'IA bâtit la soumission ${nomEntreprise} complète`}
      >
        <Link href="/devis/prevu-reel" className="text-sm font-medium text-primary hover:underline">Prévu vs réel des chantiers →</Link>
      </PageHeader>
      <SoumissionIaForm leads={leads} initialLeadId={initialLeadId} initialInput={initialInput} operatrice={marque.operatrice} textosActifs={textosActifs} />
    </div>
  );
}
