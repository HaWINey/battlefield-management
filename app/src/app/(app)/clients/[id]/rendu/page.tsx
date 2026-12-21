import { notFound } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { pieceDepuisTexte, retourInterne } from "@/lib/rendus/piece";
import { PageRenduCible } from "../../../rendus/page-cible";

export const dynamic = "force-dynamic";

export default async function RenduClientPage({ params, searchParams }: { params: { id: string }; searchParams: { retour?: string; planche?: string } }) {
  await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  const db = (await prismaOrg()).db;
  const client = await db.client.findUnique({ where: { id: params.id }, select: { id: true, name: true } });
  if (!client) notFound();
  // Pièce devinée depuis la demande du lead le plus récent du client.
  const lead = await db.lead.findFirst({ where: { clientId: client.id }, orderBy: { createdAt: "desc" }, select: { title: true, description: true } });
  const retour = retourInterne(searchParams.retour);
  return (
    <PageRenduCible
      plancheInitiale={searchParams.planche}
      pieceDefaut={pieceDepuisTexte(lead ? `${lead.title} ${lead.description ?? ""}` : null)}
      cible={{
        type: "client", id: client.id, nom: client.name,
        retour: retour ?? `/clients/${client.id}?onglet=rendus`,
        libelleRetour: retour ? (retour.startsWith("/fiches/planche/") ? "← Retour à la planche de matériaux" : "← Retour à la soumission") : `← Retour à ${client.name}`,
      }}
    />
  );
}
