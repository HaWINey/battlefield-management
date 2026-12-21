/**
 * Reprise d'Jean après un passage à l'humain pour une question d'HORAIRE seulement (2026-11-22).
 *
 * Avant : dès qu'aucun créneau ne collait, le lead passait en HANDOFF et Jean se taisait, même quand le client
 * répondait tout de suite « je suis libre lundi et mardi ». Maintenant, si le passage venait des créneaux
 * (handoff_type « creneaux », posé par l'orchestrateur) et que personne n'a encore écrit au client ni pris de
 * rendez-vous depuis, Jean reprend la conversation. L'admin reste prévenu comme avant. Tout autre passage (plainte,
 * demande d'humain, prix…) garde le silence.
 */
import { prismaOrg } from "@/lib/organisation/db";

/** Messages automatiques du CRM qui ne comptent pas comme « L'admin a écrit » (rappels, relances, courriels). */
function estAutomatique(body: string): boolean {
  return /^(Rappel\s*:|\[Courriel\])/i.test(body.trim());
}

export async function assistantPeutReprendre(lead: { id: string; engagementStatus: string; qualificationData: unknown }): Promise<boolean> {
  if (lead.engagementStatus !== "HANDOFF") return false;
  const qd = (lead.qualificationData as Record<string, unknown> | null) ?? {};
  if (qd.handoff_type !== "creneaux" || typeof qd.handoff_at !== "string") return false;
  const depuis = new Date(qd.handoff_at);
  if (isNaN(depuis.getTime())) return false;
  // Trop vieux : après 14 jours, c'est à l'admin de relancer.
  if (Date.now() - depuis.getTime() > 14 * 24 * 3600_000) return false;
  const { db } = await prismaOrg();
  const [ecrits, rdv] = await Promise.all([
    db.leadMessage.findMany({
      where: { leadId: lead.id, direction: "OUTBOUND", aiGenerated: false, createdAt: { gt: depuis } },
      select: { body: true },
    }),
    db.appointment.findFirst({ where: { leadId: lead.id, createdAt: { gt: depuis } }, select: { id: true } }),
  ]);
  if (rdv) return false;
  return !ecrits.some((m) => !estAutomatique(m.body));
}
