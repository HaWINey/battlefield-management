/**
 * Un rendez-vous pris = le lead va dans « RDV booké » (2026-11-27).
 *
 * Avant : l'IA des textos créait le rendez-vous sans jamais toucher à l'étape, et l'agent des messages privés ne la
 * changeait que depuis Nouveau / Contacté / Appelé pas répondu. Sophie Essai (lead « Perdu » depuis le 5 nov.) a
 * réécrit le 26 nov., l'IA lui a réservé une visite pour le lendemain midi et sa fiche est restée dans « Perdu » :
 * L'admin ne la voyait pas dans la colonne des rendez-vous.
 *
 * Règle, la même pour l'IA des textos, l'agent des messages privés et la fiche :
 *  - étapes d'avant la soumission, en pause ou perdues → « RDV booké » (la raison de perte est effacée) ;
 *  - soumission en cours (à faire, envoyée, à corriger, en attente) et client actif (gagné, en cours, fini) : l'étape
 *    ne recule pas, le rendez-vous est seulement à l'horaire.
 */
import type { LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { leadStageLabel } from "@/lib/labels";
import { journal } from "@/lib/journal";

export const ETAPES_VERS_RDV_BOOKE: readonly LeadStage[] = ["NOUVEAU", "CONTACTE", "APPEL_SANS_REPONSE", "PAS_SUR", "PLUS_TARD", "A_RELANCER", "PERDU"];

export function passeARdvBooke(stage: LeadStage): boolean {
  return ETAPES_VERS_RDV_BOOKE.includes(stage);
}

/** Champs du lead à écrire avec le rendez-vous ({} si l'étape ne bouge pas). */
export function donneesRdvBooke(stage: LeadStage): { stage?: "RDV_BOOKE"; perduRaison?: null; perduNote?: null; perduLe?: null } {
  if (!passeARdvBooke(stage)) return {};
  return { stage: "RDV_BOOKE", ...(stage === "PERDU" ? { perduRaison: null, perduNote: null, perduLe: null } : {}) };
}

/**
 * Effets du passage à « RDV booké », APRÈS l'écriture du lead : tâche de rappel d'une étape en pause fermée
 * (lib/leads/etapes.ts) et ligne d'audit « Étape : Perdu → RDV booké ». Au mieux : ne bloque jamais la réservation.
 */
export async function effetsRdvBooke(
  lead: { id: string; title: string; assignedToId: string | null },
  avant: LeadStage,
  acteur: { user?: AuditUser | null; par?: string | null },
): Promise<void> {
  if (!passeARdvBooke(avant)) return;
  try {
    const { appliquerEtape } = await import("@/lib/leads/etapes");
    await appliquerEtape(lead, avant, "RDV_BOOKE", null);
    const user: AuditUser = acteur.user ?? { id: null as unknown as string, name: acteur.par?.trim() || "inconnu" };
    await recordAudit({
      entityType: "LEAD",
      entityId: lead.id,
      action: "UPDATE",
      user,
      summary: `Étape : ${leadStageLabel[avant]} → ${leadStageLabel.RDV_BOOKE} (rendez-vous pris)`,
      changes: { stage: { from: leadStageLabel[avant], to: leadStageLabel.RDV_BOOKE } },
    });
  } catch (e) {
    journal.warn("[etape-rdv] effets du passage à « RDV booké » non appliqués", (e as Error).message);
  }
}

/** Passe le lead à « RDV booké » si son étape le permet (écriture + effets). Retourne vrai si l'étape a changé. */
export async function mettreRdvBooke(leadId: string, acteur: { user?: AuditUser | null; par?: string | null }): Promise<boolean> {
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, title: true, assignedToId: true, stage: true } });
  if (!lead || !passeARdvBooke(lead.stage)) return false;
  await db.lead.update({ where: { id: leadId }, data: donneesRdvBooke(lead.stage) });
  await effetsRdvBooke(lead, lead.stage, acteur);
  return true;
}
