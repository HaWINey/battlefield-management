/**
 * Étapes « en pause » du tableau des leads (L'admin, 2026-11-17 : « plus de boîtes pour classer un client
 * après la soumission : en attente, pas sûr, pour plus tard… »).
 *
 *   EN_ATTENTE   soumission envoyée, le client réfléchit : rien ne change, les suivis de soumission continuent.
 *   PAS_SUR      hésitant        → suivis automatiques arrêtés + tâche « Recontacter » à la date choisie.
 *   PLUS_TARD    projet reporté  → suivis automatiques arrêtés + tâche « Recontacter » à la date choisie.
 *   A_RELANCER   l'équipe le rappelle → suivis automatiques arrêtés + tâche « Rappeler » aujourd'hui.
 *
 * La tâche va à la personne assignée au lead. Quand le lead quitte ces étapes, sa tâche ouverte est fermée.
 */

import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import type { LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { instantQuebec } from "@/lib/fuseau-quebec";

/** Étapes où AUCUN suivi automatique (soumission, réengagement) ne doit partir. */
export const ETAPES_SANS_SUIVI_AUTO: LeadStage[] = ["PAS_SUR", "PLUS_TARD", "A_RELANCER"];
/** Étapes qui demandent une date de rappel. */
export const ETAPES_AVEC_DATE: LeadStage[] = ["PAS_SUR", "PLUS_TARD"];
/** Délai proposé par défaut (jours) dans la fenêtre « Quand le recontacter ? ». */
export const DELAI_DEFAUT_JOURS: Partial<Record<LeadStage, number>> = { PAS_SUR: 14, PLUS_TARD: 60 };

export const PREFIXE_TACHE = "📞 ";
const titreTache = (stage: LeadStage, titre: string) =>
  stage === "A_RELANCER" ? `${PREFIXE_TACHE}Rappeler ${titre}` : `${PREFIXE_TACHE}Recontacter ${titre} (${stage === "PAS_SUR" ? "pas sûr" : "plus tard"})`;

/** Date de rappel valide : « AAAA-MM-JJ » → 9 h heure de Québec ce jour-là (null si illisible ou passée de plus d'un jour). */
export function lireDateRappel(v: string | null | undefined, maintenant = new Date()): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  // L2A-07 : 9 h à Québec en heure d'été aussi (« -05:00 » codé en dur donnait 10 h l'été).
  const [a, m, j] = v.split("-").map(Number);
  if (m < 1 || m > 12 || j < 1 || j > 31) return null;
  const d = instantQuebec(a, m, j, 9);
  if (isNaN(d.getTime()) || d.getTime() < maintenant.getTime() - 86_400_000) return null;
  return d;
}

export function dateParDefaut(stage: LeadStage, maintenant = new Date()): Date {
  return new Date(maintenant.getTime() + (DELAI_DEFAUT_JOURS[stage] ?? 0) * 86_400_000);
}

/**
 * Effets d'un changement d'étape manuel. Appelé APRÈS la mise à jour du lead.
 * `rappel` : date choisie (PAS_SUR / PLUS_TARD) ; absente → délai par défaut.
 */
export async function appliquerEtape(
  lead: { id: string; title: string; assignedToId: string | null },
  avant: LeadStage,
  apres: LeadStage,
  rappel: Date | null,
  maintenant = new Date(),
): Promise<{ suivisArretes: boolean; tacheLe: Date | null }> {
  const db = (await prismaOrg()).db;
  // Quitte une étape en pause (ou passe de l'une à l'autre) : la tâche de rappel ouverte n'a plus lieu d'être.
  if (ETAPES_SANS_SUIVI_AUTO.includes(avant) && avant !== apres) {
    await db.todo.updateMany({ where: { leadId: lead.id, statut: { not: "FAIT" }, titre: { startsWith: PREFIXE_TACHE } }, data: { statut: "FAIT" } });
  }
  if (!ETAPES_SANS_SUIVI_AUTO.includes(apres)) return { suivisArretes: false, tacheLe: null };

  const { annulerSuivisRestants } = await import("@/lib/actions/soumission-followup");
  const { annulerSuivisLead } = await import("@/lib/actions/lead-followup");
  await annulerSuivisRestants(lead.id);
  await annulerSuivisLead(lead.id);

  const le = apres === "A_RELANCER" ? maintenant : (rappel ?? dateParDefaut(apres, maintenant));
  await creerTacheSuiviLead({
      organizationId: await getOrgId(),
      titre: titreTache(apres, lead.title),
      description: apres === "A_RELANCER" ? "Lead placé dans « À relancer » : à rappeler." : `Lead placé dans « ${apres === "PAS_SUR" ? "Pas sûr" : "Plus tard"} » : les suivis automatiques sont arrêtés.`,
      priorite: apres === "A_RELANCER" ? "HAUTE" : "NORMALE",
      statut: "A_FAIRE",
      echeance: le,
      leadId: lead.id,
      assignedToId: lead.assignedToId,
      ...(lead.assignedToId ? { assignations: { create: [{ userId: lead.assignedToId, organizationId: await getOrgId() }] } } : {}),
  });
  return { suivisArretes: true, tacheLe: le };
}
