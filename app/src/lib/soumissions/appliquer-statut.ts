/**
 * Changement de statut d'un devis et ses effets (verrou de l'estimation, relances et étape du lead, soumission du lead,
 * rabais à l'envoi, commission PAP, audit). Sorti de app/(app)/devis/actions.ts (lot 1, L1-03) pour être partagé par
 * `devis.setQuoteStatus` et `devis.annulerSignee` SANS être une fonction de premier niveau d'un fichier "use server"
 * (qui serait enregistrée comme action appelable sans contrôle de rôle). Les gardes (signée, contrat) sont dans les actions.
 */
import { revalidatePath } from "next/cache";
import type { QuoteStatus } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { quoteStatusLabel } from "@/lib/labels";
import { marquerSoumissionEnvoyee, annulerSuivisRestants } from "@/lib/actions/soumission-followup";

/** Statut et ses effets (lead, relances, commission PAP, audit). `motif` : ajouté à l'audit (annulation d'une signée). */
export async function appliquerStatutDevis(
  user: AuditUser,
  id: string,
  before: { leadId: string | null; status: QuoteStatus },
  status: QuoteStatus,
  motif?: string,
): Promise<{ ok: boolean; error?: string }> {
  await (await prismaOrg()).db.quote.update({ where: { id }, data: { status } });
  // Envoyée ou acceptée : l'estimation d'origine se verrouille (tant que BROUILLON, elle reste modifiable).
  if (status === "ENVOYE" || status === "ACCEPTE") {
    const { verrouillerEstimationsDuDevis } = await import("@/lib/estimate/verrou");
    await verrouillerEstimationsDuDevis(id);
  }

  // Lead Engine : un devis lié à un lead pilote la machine à états du lead
  // (suivis SMS J+2/5/10 après envoi, arrêt des relances quand c'est réglé).
  if (before && before.leadId && before.status !== status) {
    const leadId = before.leadId;
    if (status === "ENVOYE") {
      await marquerSoumissionEnvoyee(id);
      // Marquée « envoyée » à la main (remise en personne, autre courriel) : le décompte du rabais part aussi.
      await (await import("@/lib/devis-rabais")).demarrerRabaisALEnvoi(id);
    } else if (status === "ACCEPTE" || status === "REFUSE" || status === "EXPIRE") {
      await annulerSuivisRestants(leadId, id); // seulement les relances de CETTE soumission
      const soumStatut = status === "ACCEPTE" ? "ACCEPTEE" : status === "REFUSE" ? "REFUSEE" : "SANS_REPONSE";
      await (await prismaOrg()).db.soumission.updateMany({ where: { quoteId: id }, data: { statut: soumStatut } });
      // Refusée : le lead n'est « perdu » que s'il ne lui reste aucune autre soumission envoyée ou signée (autre projet).
      const autreVivante = status === "REFUSE"
        ? await (await prismaOrg()).db.quote.count({ where: { leadId, id: { not: id }, status: { in: ["ENVOYE", "ACCEPTE"] } } })
        : 0;
      if (status !== "EXPIRE" && !autreVivante) {
        await (await prismaOrg()).db.lead.update({
          where: { id: leadId },
          data: { engagementStatus: status === "ACCEPTE" ? "GAGNE" : "PERDU" },
        });
      }
    }
  }

  // Porte-à-porte (plan 18 §7 règle 3) : signée → commission calculée ; refusée / revenue en arrière → annulée (au mieux).
  if (before && before.status !== status && (status === "ACCEPTE" || before.status === "ACCEPTE")) {
    const { surStatutSoumission } = await import("@/lib/pap/commissions");
    await surStatutSoumission(id, status);
  }

  if (before && before.status !== status) {
    await recordAudit({
      entityType: "QUOTE",
      entityId: id,
      action: "UPDATE",
      user,
      summary: `Statut : ${quoteStatusLabel[before.status]} → ${quoteStatusLabel[status]}${motif ? ` (soumission signée annulée : ${motif})` : ""}`,
      changes: { status: { from: quoteStatusLabel[before.status], to: quoteStatusLabel[status] }, ...(motif ? { motif: { from: "—", to: motif } } : {}) },
    });
  }
  revalidatePath("/devis");
  revalidatePath(`/devis/${id}`);
  return { ok: true };
}

