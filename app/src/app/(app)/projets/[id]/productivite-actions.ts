"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { action, type ResultatAction } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { exigerTacheVisible } from "@/lib/securite/acces-projet";
import { multiplicateurRencontre, observation, type FacteurChoix } from "@/lib/estimate/calibration";
import { heuresFeuillesApprouvees } from "@/lib/terrain/feuille-equipe-serveur";

/**
 * R35/R36 — Fin d'une tâche issue d'une estimation V2 : quantité réalisée (+ facteurs rencontrés) → observation de
 * productivité (quantité / heures-personne pointées sur la tâche). Refaire « Terminer » met l'observation à jour.
 */
export const terminerTacheProductivite = action({ nom: "projets.terminerTacheProductivite", roles: rolesPour("projets") }, () => async (user, scheduleTaskId: string, p: { quantiteRealisee: number; facteurs: string[] }): Promise<ResultatAction & { tauxObserve?: number }> => {
  // Chargé de projet : tâche d'un de SES projets seulement (L2B-06).
  await exigerTacheVisible(user, scheduleTaskId);
  const { db, orgId } = await prismaOrg();
  const t = await db.scheduleTask.findUniqueOrThrow({ where: { id: scheduleTaskId } });
  if (!t.workTaskCode) return { ok: false, error: "Cette tâche ne vient pas d'une estimation V2." };
  if (!Number.isFinite(p.quantiteRealisee) || p.quantiteRealisee < 0) return { ok: false, error: "Quantité invalide" };
  const facteurs = (p.facteurs ?? []).filter((f) => /^[A-Z0-9_]+:.+$/.test(f)).slice(0, 10);
  const entrees = await db.timeClockEntry.findMany({ where: { taskId: t.id, clockOut: { not: null } }, select: { heuresTravaillees: true } });
  const heuresPointage = Math.round(entrees.reduce((s, e) => s + Number(e.heuresTravaillees ?? 0), 0) * 100) / 100;
  // L9-07 : heures de la tâche dans les feuilles d'équipe APPROUVÉES quand il y en a (le pointage donne au mieux une
  // tâche par quart), sinon le pointage (comportement d'avant).
  const heuresFeuilles = await heuresFeuillesApprouvees(t.id);
  const heures = heuresFeuilles > 0 ? heuresFeuilles : heuresPointage;
  await db.scheduleTask.update({ where: { id: t.id }, data: { quantiteRealisee: new Prisma.Decimal(p.quantiteRealisee), facteursRencontres: facteurs, termineeLe: t.termineeLe ?? new Date(), progression: 100 } });
  const [wt, catalogue] = await Promise.all([
    db.workTask.findUnique({ where: { organizationId_code: { organizationId: orgId, code: t.workTaskCode } }, select: { categorie: true } }),
    db.estimateFactor.findMany({ select: { code: true, categoriesTaches: true, choix: true } }),
  ]);
  const obs = observation(p.quantiteRealisee, heures, multiplicateurRencontre(facteurs, wt?.categorie ?? "", catalogue as unknown as FacteurChoix[]));
  if (!obs) {
    await db.taskProductivityObservation.deleteMany({ where: { scheduleTaskId: t.id } });
    revalidatePath(`/projets/${t.projectId}`);
    return { ok: true, error: heures > 0 ? undefined : "Tâche terminée, mais aucune heure pointée sur cette tâche : pas d'observation de productivité." };
  }
  const data = {
    workTaskCode: t.workTaskCode, projectId: t.projectId, quantite: new Prisma.Decimal(p.quantiteRealisee), heuresPersonne: new Prisma.Decimal(heures),
    heuresPrevues: t.heuresPrevues, tauxObserve: new Prisma.Decimal(obs.tauxObserve), tauxNormalise: new Prisma.Decimal(obs.tauxNormalise), facteurs, date: new Date(),
  };
  await db.taskProductivityObservation.upsert({ where: { scheduleTaskId: t.id }, create: { organizationId: orgId, scheduleTaskId: t.id, ...data }, update: data });
  await recordAudit({ entityType: "PROJECT", entityId: t.projectId, action: "UPDATE", user, summary: `Tâche « ${t.nom} » terminée : ${p.quantiteRealisee} ${t.unite ?? ""} en ${heures} h-personne (${obs.tauxObserve}/h)` });
  revalidatePath(`/projets/${t.projectId}`);
  return { ok: true, tauxObserve: obs.tauxObserve };
});
