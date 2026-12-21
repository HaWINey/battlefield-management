/**
 * Module 16 — projet planifié SANS soumission acceptée (entente verbale, conversion d'un lead avec des dates) :
 * il n'y a rien dont tirer un plan. Le chantier garde une seule tâche à l'échéancier pour paraître au Gantt et au
 * calendrier ; dès qu'une soumission est acceptée, « Démarrer le projet » génère le vrai plan.
 */
import { prismaOrg } from "@/lib/organisation/db";

export async function planifierSansSoumission(p: { projectId: string; titre: string; dateDebut: Date; dateFin: Date; assigneId: string | null }): Promise<void> {
  const { db, orgId } = await prismaOrg();
  const dureeJours = Math.max(1, Math.round((p.dateFin.getTime() - p.dateDebut.getTime()) / 86_400_000) + 1);
  await db.scheduleTask.create({
    data: { organizationId: orgId, projectId: p.projectId, nom: `Travaux — ${p.titre}`.slice(0, 120), dateDebut: p.dateDebut, dateFin: p.dateFin, dureeJours, assignedToUserId: p.assigneId, origine: "MANUEL" },
  });
}

/** La fonction « Démarrage de projet » est-elle active pour l'entreprise courante ? */
export async function demarrageActif(): Promise<boolean> {
  const { getOrgId } = await import("@/lib/organisation/contexte");
  const { hasFeature } = await import("@/lib/acces/droits");
  return hasFeature(await getOrgId(), "demarrage_projet").catch(() => false);
}
