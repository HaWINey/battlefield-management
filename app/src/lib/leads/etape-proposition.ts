/**
 * Plan 3D / matériaux envoyés au client = le lead va dans « Proposition 3D + matériaux » (L'admin, 2026-12-03).
 *
 * Déclencheurs : lien du configurateur 3D envoyé (lib/configurateur-3d/serveur/flux.ts, pas les relances) et planche de
 * matériaux envoyée pour avis (fiches/planches-actions.ts). Seulement depuis « RDV booké » ou « Soumission à faire » :
 * un lead déjà en soumission, en pause, perdu ou client ne bouge pas (jamais de recul). L'envoi de la soumission le fait
 * ensuite passer à « Soumission envoyée » comme avant.
 */
import type { LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { leadStageLabel } from "@/lib/labels";
import { journal } from "@/lib/journal";

export const ETAPES_VERS_PROPOSITION_3D: readonly LeadStage[] = ["RDV_BOOKE", "SOUMISSION_A_FAIRE"];

export function passeAProposition3D(stage: LeadStage): boolean {
  return ETAPES_VERS_PROPOSITION_3D.includes(stage);
}

/**
 * Passe le lead à « Proposition 3D » si son étape le permet. Au mieux : ne bloque jamais l'envoi qui l'a déclenché.
 * Retourne vrai si l'étape a changé.
 */
export async function mettreProposition3D(leadId: string | null | undefined, quoi: string, user?: AuditUser | null): Promise<boolean> {
  if (!leadId) return false;
  try {
    const { db } = await prismaOrg();
    const lead = await db.lead.findUnique({ where: { id: leadId }, select: { stage: true } });
    if (!lead || !passeAProposition3D(lead.stage)) return false;
    // Condition sur l'étape dans l'écriture : deux envois simultanés ou un changement entre-temps ne font rien reculer.
    const r = await db.lead.updateMany({ where: { id: leadId, stage: lead.stage }, data: { stage: "PROPOSITION_3D" } });
    if (!r.count) return false;
    await recordAudit({
      entityType: "LEAD",
      entityId: leadId,
      action: "UPDATE",
      user: user ?? { id: null as unknown as string, name: "système" },
      summary: `Étape : ${leadStageLabel[lead.stage]} → ${leadStageLabel.PROPOSITION_3D} (${quoi})`,
      changes: { stage: { from: leadStageLabel[lead.stage], to: leadStageLabel.PROPOSITION_3D } },
    });
    return true;
  } catch (e) {
    journal.warn("[etape-proposition] passage à « Proposition 3D » non appliqué", (e as Error).message);
    return false;
  }
}
