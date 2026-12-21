import { notFound } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { pieceDepuisTexte, retourInterne } from "@/lib/rendus/piece";
import { PageRenduCible } from "../../../rendus/page-cible";

export const dynamic = "force-dynamic";

export default async function RenduLeadPage({ params, searchParams }: { params: { id: string }; searchParams: { retour?: string; planche?: string } }) {
  await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: params.id }, select: { id: true, title: true, description: true } });
  if (!lead) notFound();
  const retour = retourInterne(searchParams.retour);
  return (
    <PageRenduCible
      plancheInitiale={searchParams.planche}
      pieceDefaut={pieceDepuisTexte(`${lead.title} ${lead.description ?? ""}`)}
      cible={{
        type: "lead", id: lead.id, nom: lead.title,
        retour: retour ?? `/leads/${lead.id}?onglet=rendus`,
        libelleRetour: retour ? (retour.startsWith("/fiches/planche/") ? "← Retour à la planche de matériaux" : "← Retour à la soumission") : `← Retour à ${lead.title}`,
      }}
    />
  );
}
