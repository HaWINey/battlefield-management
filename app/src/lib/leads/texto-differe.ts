import type { Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { finHeuresSilence } from "@/lib/heures-silence";

/**
 * Premier texto à un lead PENDANT les heures de silence (QUIET_HOURS) : rien ne part maintenant. Le message est
 * journalisé dans le fil, un job SEND_SMS l'envoie à la fin du silence (heure de Québec) et le lead passe à
 * CONTACTE_AUTO. Sert à l'arrivée d'un lead (lib/lead-intake.ts) et à l'ajout par scan (scanner/actions.ts).
 */
export async function planifierTextoApresSilence(leadId: string, body: string, opts: { aiGenerated: boolean }): Promise<Date> {
  const { db } = await prismaOrg();
  const organizationId = await getOrgId();
  const runAt = finHeuresSilence(new Date(), process.env.QUIET_HOURS);
  await db.leadMessage.create({
    data: { organizationId, leadId, channel: "SMS", direction: "OUTBOUND", body, aiGenerated: opts.aiGenerated },
  });
  await db.scheduledJob.create({
    data: { organizationId, type: "SEND_SMS", runAt, status: "PENDING", payload: { leadId, body } as unknown as Prisma.InputJsonValue },
  });
  await db.lead.update({ where: { id: leadId }, data: { engagementStatus: "CONTACTE_AUTO", lastContactedAt: new Date() } });
  return runAt;
}
