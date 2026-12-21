"use server";

import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { exigerAffectationVisible, exigerDependanceVisible, exigerProjetVisible, exigerTacheVisible } from "@/lib/securite/acces-projet";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { existeDansOrg, membreActif } from "@/lib/organisation/exiger";
import { computeEndDate, businessDaysBetween, shiftBusinessDays } from "@/lib/planning";
import { Prisma, type DependencyType } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { creeraitUneBoucle } from "@/lib/cpm";

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

function parseDate(v: FormDataEntryValue | null): Date | null {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Propage les contraintes de dépendances à partir d'une tâche modifiée.
 * Gère FS / SS / FF / SF avec décalage (lag) en jours ouvrables.
 * La durée des successeurs est conservée (on recalcule leur date de fin).
 */
async function cascade(projectId: string, startTaskId: string) {
  const { db } = await prismaOrg();
  const tasks = await db.scheduleTask.findMany({ where: { projectId } });
  const deps = await db.taskDependency.findMany({
    where: { predecessor: { projectId } },
  });
  const byId = new Map(tasks.map((t) => [t.id, { ...t }]));
  const updates = new Map<string, { dateDebut: Date; dateFin: Date }>();

  const queue: string[] = [startTaskId];
  let guard = 0;
  while (queue.length && guard < 1000) {
    guard++;
    const currentId = queue.shift()!;
    const current = byId.get(currentId);
    if (!current) continue;

    for (const dep of deps.filter((d) => d.predecessorId === currentId)) {
      const succ = byId.get(dep.successorId);
      if (!succ) continue;
      const duration = Math.max(0, businessDaysBetween(succ.dateDebut, succ.dateFin) - 1);

      // Date de début minimale du successeur selon le type de lien.
      let minStart: Date;
      switch (dep.type as DependencyType) {
        case "SS":
          minStart = shiftBusinessDays(current.dateDebut, dep.lagJours);
          break;
        case "FF":
        case "SF":
          // Approximation : on aligne sur la fin du prédécesseur.
          minStart = shiftBusinessDays(current.dateFin, dep.lagJours - duration);
          break;
        case "FS":
        default:
          minStart = shiftBusinessDays(current.dateFin, dep.lagJours + 1);
          break;
      }

      if (succ.dateDebut < minStart) {
        const newStart = minStart;
        const newEnd = computeEndDate(newStart, duration + 1);
        succ.dateDebut = newStart;
        succ.dateFin = newEnd;
        updates.set(succ.id, { dateDebut: newStart, dateFin: newEnd });
        queue.push(succ.id);
      }
    }
  }

  for (const [id, u] of updates) {
    await db.scheduleTask.update({ where: { id }, data: u });
  }
}

export const createTask = action({ nom: "schedule.createTask", roles: rolesPour("projets") }, () => async (user, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const projectId = String(formData.get("projectId") ?? "");
  await exigerProjetVisible(user, projectId);
  const nom = String(formData.get("nom") ?? "").trim();
  const start = parseDate(formData.get("dateDebut"));
  const duree = parseInt(String(formData.get("dureeJours") ?? "1"), 10) || 1;
  const isMilestone = formData.get("isMilestone") === "on";
  const couleur = (formData.get("couleur") as string) || null;
  const assignedToUserId = (formData.get("assignedToUserId") as string) || null;
  const parentTaskId = (formData.get("parentTaskId") as string) || null;
  // Tâche tirée de la 3D signée (lib/configurateur-3d/serveur/chantier.ts) : origine, clé et quantités gardées.
  const de3d = formData.get("origine") === "CONFIGURATEUR_3D";
  const nombreDe = (k: string) => { const v = Number(formData.get(k)); return de3d && formData.get(k) && Number.isFinite(v) && v >= 0 ? new Prisma.Decimal(Math.round(v * 100) / 100) : null; };
  const texteDe = (k: string, max: number) => (de3d ? String(formData.get(k) ?? "").trim().slice(0, max) || null : null);

  if (!projectId || !nom || !start) {
    return { ok: false, error: "Nom et date de début requis" };
  }
  // Audit 2e organisation (E1, E7) : personne assignée = membre actif de l'organisation ; tâche parente = du même projet.
  if (!(await membreActif(db, orgId, assignedToUserId))) return { ok: false, error: "Personne assignée introuvable." };
  if (parentTaskId && !(await db.scheduleTask.findFirst({ where: { id: parentTaskId, projectId }, select: { id: true } }))) return { ok: false, error: "Tâche parente introuvable." };

  const dureeJours = isMilestone ? 0 : duree;
  const dateFin = isMilestone ? start : computeEndDate(start, dureeJours);

  const last = await db.scheduleTask.findFirst({
    where: { projectId },
    orderBy: { ordre: "desc" },
  });

  const task = await db.scheduleTask.create({
    data: {
      organizationId: orgId,
      projectId,
      nom,
      dateDebut: start,
      dateFin,
      dureeJours,
      isMilestone,
      couleur,
      assignedToUserId,
      parentTaskId,
      ordre: (last?.ordre ?? 0) + 1,
      ...(de3d ? { origine: "CONFIGURATEUR_3D", sourceRef: texteDe("sourceRef", 120), workTaskCode: texteDe("workTaskCode", 60), unite: texteDe("unite", 30), quantitePrevue: nombreDe("quantitePrevue"), heuresPrevues: nombreDe("heuresPrevues") } : {}),
    },
  });
  revalidatePath(`/projets/${projectId}`);
  revalidatePath("/planification");
  return { ok: true, id: task.id };
});

export const updateTaskDates = action({ nom: "schedule.updateTaskDates", roles: rolesPour("projets") }, () => async (user, id: string, dateDebut: string, dateFin: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await exigerTacheVisible(user, id);
  const start = new Date(dateDebut);
  const end = new Date(dateFin);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { ok: false, error: "Dates invalides" };
  }
  const task = await db.scheduleTask.update({
    where: { id },
    data: {
      dateDebut: start,
      dateFin: end,
      dureeJours: businessDaysBetween(start, end),
      // Module 16 (R14) : modifiée à la main → la régénération du plan n'y touche plus.
      modifieManuellement: true,
    },
  });
  await recordAudit({ entityType: "SCHEDULE_TASK", entityId: id, action: "UPDATE", user, summary: `Tâche « ${task.nom} » déplacée : ${dateDebut.slice(0, 10)} → ${dateFin.slice(0, 10)}` });
  await cascade(task.projectId, id);
  revalidatePath(`/projets/${task.projectId}`);
  revalidatePath("/planification");
  return { ok: true };
});

export const setTaskProgress = action({ nom: "schedule.setTaskProgress", roles: "connecte" }, () => async (user, id: string, progression: number): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await exigerTacheVisible(user, id);
  const p = Math.max(0, Math.min(100, Math.round(progression)));
  const task = await db.scheduleTask.update({
    where: { id },
    data: { progression: p },
  });
  revalidatePath(`/projets/${task.projectId}`);
  revalidatePath("/planification");
  return { ok: true };
});

export const updateTask = action({ nom: "schedule.updateTask", roles: rolesPour("projets") }, () => async (user, id: string, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  await exigerTacheVisible(user, id);
  const nom = String(formData.get("nom") ?? "").trim();
  const start = parseDate(formData.get("dateDebut"));
  const duree = parseInt(String(formData.get("dureeJours") ?? "1"), 10) || 1;
  const isMilestone = formData.get("isMilestone") === "on";
  const couleur = (formData.get("couleur") as string) || null;
  const assignedToUserId = (formData.get("assignedToUserId") as string) || null;
  if (!nom || !start) return { ok: false, error: "Nom et date de début requis" };
  // Audit 2e organisation (E7) : une personne assignée NOUVELLE doit être membre actif de l'organisation.
  const avant = await db.scheduleTask.findUnique({ where: { id }, select: { assignedToUserId: true } });
  if (assignedToUserId !== (avant?.assignedToUserId ?? null) && !(await membreActif(db, orgId, assignedToUserId))) return { ok: false, error: "Personne assignée introuvable." };

  const dureeJours = isMilestone ? 0 : duree;
  const dateFin = isMilestone ? start : computeEndDate(start, dureeJours);

  const task = await db.scheduleTask.update({
    where: { id },
    data: { nom, dateDebut: start, dateFin, dureeJours, isMilestone, couleur, assignedToUserId, modifieManuellement: true },
  });
  await recordAudit({ entityType: "SCHEDULE_TASK", entityId: id, action: "UPDATE", user, summary: `Tâche « ${nom} » modifiée (début ${start.toISOString().slice(0, 10)}, ${dureeJours} j)` });
  await cascade(task.projectId, id);
  revalidatePath(`/projets/${task.projectId}`);
  revalidatePath("/planification");
  return { ok: true };
});

export const deleteTask = action({ nom: "schedule.deleteTask", roles: rolesPour("projets") }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await exigerTacheVisible(user, id);
  const task = await db.scheduleTask.delete({ where: { id } });
  // L2B-12 : la suppression laisse une trace (elle n'en laissait aucune).
  await recordAudit({ entityType: "SCHEDULE_TASK", entityId: id, action: "DELETE", user, summary: `Tâche « ${task.nom} » supprimée de l'échéancier` });
  revalidatePath(`/projets/${task.projectId}`);
  revalidatePath("/planification");
  return { ok: true };
});

export const addDependency = action({ nom: "schedule.addDependency", roles: rolesPour("projets") }, () => async (user, predecessorId: string, successorId: string, type: DependencyType = "FS", lagJours: number = 0): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  await exigerTacheVisible(user, predecessorId);
  await exigerTacheVisible(user, successorId);
  if (predecessorId === successorId) {
    return { ok: false, error: "Une tâche ne peut dépendre d'elle-même" };
  }
  const pred = await db.scheduleTask.findUnique({ where: { id: predecessorId } });
  if (!pred) return { ok: false, error: "Prédécesseur introuvable" };
  const succ = await db.scheduleTask.findUnique({ where: { id: successorId }, select: { projectId: true, nom: true } });
  if (!succ) return { ok: false, error: "Successeur introuvable" };
  if (succ.projectId !== pred.projectId) return { ok: false, error: "Les deux tâches doivent être du même projet." };
  // L2B-03 : refuser une boucle (A→B puis B→A) ; sinon la cascade des dates tournait jusqu'à sa limite.
  const deps = await db.taskDependency.findMany({ where: { predecessor: { projectId: pred.projectId } }, select: { predecessorId: true, successorId: true } });
  if (creeraitUneBoucle(deps, predecessorId, successorId)) {
    return { ok: false, error: `Ce lien créerait une boucle : « ${pred.nom} » attend déjà « ${succ.nom} ».` };
  }
  let depId: string;
  try {
    depId = (await db.taskDependency.create({
      data: { organizationId: orgId, predecessorId, successorId, type, lagJours },
    })).id;
  } catch {
    return { ok: false, error: "Cette dépendance existe déjà" };
  }
  await cascade(pred.projectId, predecessorId);
  revalidatePath(`/projets/${pred.projectId}`);
  revalidatePath("/planification");
  return { ok: true, id: depId };
});

export const removeDependency = action({ nom: "schedule.removeDependency", roles: rolesPour("projets") }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await exigerDependanceVisible(user, id);
  const dep = await db.taskDependency.findUnique({
    where: { id },
    include: { predecessor: true },
  });
  await db.taskDependency.delete({ where: { id } });
  if (dep) {
    revalidatePath(`/projets/${dep.predecessor.projectId}`);
    revalidatePath("/planification");
  }
  return { ok: true };
});

export const assignResource = action({ nom: "schedule.assignResource", roles: rolesPour("projets") }, () => async (user, taskId: string, resourceId: string): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  await exigerTacheVisible(user, taskId);
  // Audit 2e organisation (E1) : la ressource doit exister dans l'organisation.
  if (!(await existeDansOrg(db, "resource", resourceId))) return { ok: false, error: "Ressource introuvable." };
  let affectationId: string;
  try {
    affectationId = (await db.taskAssignment.create({ data: { organizationId: orgId, taskId, resourceId } })).id;
  } catch {
    return { ok: false, error: "Ressource déjà affectée" };
  }
  const task = await db.scheduleTask.findUnique({ where: { id: taskId } });
  if (task) revalidatePath(`/projets/${task.projectId}`);
  revalidatePath("/planification");
  return { ok: true, id: affectationId };
});

export const unassignResource = action({ nom: "schedule.unassignResource", roles: rolesPour("projets") }, () => async (user, assignmentId: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await exigerAffectationVisible(user, assignmentId);
  const a = await db.taskAssignment.delete({ where: { id: assignmentId }, select: { task: { select: { projectId: true } } } });
  revalidatePath("/planification");
  revalidatePath(`/projets/${a.task.projectId}`);
  return { ok: true };
});

export const createResource = action({ nom: "schedule.createResource", roles: ["ADMIN", "OFFICE"] }, () => async (_user, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const nom = String(formData.get("nom") ?? "").trim();
  const type = String(formData.get("type") ?? "EQUIPE");
  if (!nom) return { ok: false, error: "Nom requis" };
  const r = await db.resource.create({ data: { organizationId: orgId, nom, type: type as never } });
  revalidatePath("/planification");
  return { ok: true, id: r.id };
});

/** Détails d'une barre hors formulaire du Gantt (voir `updateTaskDetails`). Champ absent = inchangé. */
export interface DetailsTache {
  visibleClient?: boolean;
  /** Libellé montré au client (courriel de confirmation, portail) ; null = le nom de la tâche. */
  libelleClient?: string | null;
  /** Heures-personnes prévues ; null = aucune. */
  heuresPrevues?: number | null;
}

/**
 * Détails d'une barre que le formulaire du Gantt ne touche pas : visible par le client, libellé client, heures prévues.
 * Libellé ou heures modifiés = « modifiée à la main » (la régénération du plan ne les écrase plus).
 */
export const updateTaskDetails = action({ nom: "schedule.updateTaskDetails", roles: rolesPour("projets") }, () => async (user, id: string, details: DetailsTache): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await exigerTacheVisible(user, id);
  const d = details ?? {};
  const data: { visibleClient?: boolean; libelleClient?: string | null; heuresPrevues?: Prisma.Decimal | null; modifieManuellement?: boolean } = {};
  if (d.visibleClient !== undefined) data.visibleClient = d.visibleClient === true;
  if (d.libelleClient !== undefined) {
    const l = typeof d.libelleClient === "string" ? d.libelleClient.trim() : "";
    if (l.length > 200) return { ok: false, error: "Libellé client : 200 caractères au plus" };
    data.libelleClient = l || null;
  }
  if (d.heuresPrevues !== undefined) {
    if (d.heuresPrevues === null) data.heuresPrevues = null;
    else {
      const h = Number(d.heuresPrevues);
      if (!Number.isFinite(h) || h < 0 || h > 100000) return { ok: false, error: "Heures prévues invalides" };
      data.heuresPrevues = new Prisma.Decimal(Math.round(h * 100) / 100);
    }
  }
  if (!Object.keys(data).length) return { ok: false, error: "Aucun changement" };
  if (data.libelleClient !== undefined || data.heuresPrevues !== undefined) data.modifieManuellement = true;
  const task = await db.scheduleTask.update({ where: { id }, data });
  const quoi = [
    data.visibleClient !== undefined ? (data.visibleClient ? "visible par le client" : "cachée au client") : null,
    data.libelleClient !== undefined ? `libellé client « ${data.libelleClient ?? task.nom} »` : null,
    data.heuresPrevues !== undefined ? `heures prévues ${data.heuresPrevues === null ? "retirées" : Number(data.heuresPrevues)}` : null,
  ].filter(Boolean).join(", ");
  await recordAudit({ entityType: "SCHEDULE_TASK", entityId: id, action: "UPDATE", user, summary: `Tâche « ${task.nom} » : ${quoi}` });
  revalidatePath(`/projets/${task.projectId}`);
  revalidatePath("/planification");
  return { ok: true, id };
});
