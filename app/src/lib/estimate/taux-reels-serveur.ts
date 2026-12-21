/**
 * Lecture des taux réels (L9-01) : observations des chantiers terminés de l'ENTREPRISE courante (prismaOrg), 12 derniers
 * mois, puis calcul pur (taux-reels.ts). Utilisé par l'éditeur d'estimation et l'outil MCP taux_production.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { calculerTauxReels, type TauxReel } from "./taux-reels";

export async function lireTauxReels(codes?: string[]): Promise<Record<string, TauxReel>> {
  const { db } = await prismaOrg();
  const maintenant = new Date();
  const depuis = new Date(maintenant.getTime() - 365 * 86_400_000);
  const obs = await db.taskProductivityObservation.findMany({
    where: { date: { gte: depuis }, ...(codes ? { workTaskCode: { in: codes } } : {}) },
    select: { workTaskCode: true, projectId: true, tauxNormalise: true, heuresPersonne: true, date: true },
  });
  return calculerTauxReels(
    obs.map((o) => ({ workTaskCode: o.workTaskCode, projectId: o.projectId, tauxNormalise: Number(o.tauxNormalise), heuresPersonne: Number(o.heuresPersonne), date: o.date.toISOString() })),
    maintenant.toISOString(),
  );
}
