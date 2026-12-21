import { prismaOrg } from "@/lib/organisation/db";
import { criticalTaskIds } from "@/lib/cpm";
import { conflitsRessources } from "@/lib/planification/conflits";
import type { BoardTask, Overload } from "@/components/gantt/schedule-board";

interface RangeAssign {
  resourceId: string;
  resourceNom: string;
  taskNom: string;
  start: Date;
  end: Date;
}

function detectOverloads(assigns: RangeAssign[]): Overload[] {
  const byResource = new Map<string, RangeAssign[]>();
  for (const a of assigns) {
    const list = byResource.get(a.resourceId) ?? [];
    list.push(a);
    byResource.set(a.resourceId, list);
  }
  const out: Overload[] = [];
  for (const list of byResource.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (a.start <= b.end && b.start <= a.end) {
          out.push({ resourceNom: a.resourceNom, taskA: a.taskNom, taskB: b.taskNom });
        }
      }
    }
  }
  return out;
}

export async function getProjectSchedule(projectId: string) {
  const { db } = await prismaOrg();
  const tasks = await db.scheduleTask.findMany({
    where: { projectId },
    orderBy: [{ ordre: "asc" }, { dateDebut: "asc" }],
    include: {
      assignedToUser: true,
      assignments: { include: { resource: true } },
      dependenciesIn: { include: { predecessor: true } },
    },
  });

  const deps = await db.taskDependency.findMany({
    where: { predecessor: { projectId } },
  });

  const criticalSet = criticalTaskIds(
    tasks.map((t) => ({ id: t.id, dateDebut: t.dateDebut, dateFin: t.dateFin })),
    deps.map((d) => ({ predecessorId: d.predecessorId, successorId: d.successorId })),
  );

  const boardTasks: BoardTask[] = tasks.map((t) => ({
    id: t.id,
    nom: t.nom,
    dateDebut: t.dateDebut.toISOString(),
    dateFin: t.dateFin.toISOString(),
    dureeJours: t.dureeJours,
    progression: t.progression,
    isMilestone: t.isMilestone,
    couleur: t.couleur,
    assignedToUserName: t.assignedToUser?.name ?? null,
    incomingDeps: t.dependenciesIn.map((d) => ({
      id: d.id,
      predecessorId: d.predecessorId,
      predecessorNom: d.predecessor.nom,
      type: d.type,
      lagJours: d.lagJours,
    })),
    assignments: t.assignments.map((a) => ({
      id: a.id,
      resourceNom: a.resource.nom,
      resourceType: a.resource.type,
    })),
  }));

  const assigns: RangeAssign[] = tasks.flatMap((t) =>
    t.assignments.map((a) => ({
      resourceId: a.resourceId,
      resourceNom: a.resource.nom,
      taskNom: t.nom,
      start: t.dateDebut,
      end: t.dateFin,
    })),
  );

  return {
    boardTasks,
    criticalIds: Array.from(criticalSet),
    overloads: [...detectOverloads(assigns), ...(await conflitsAutresProjets(projectId, tasks))],
  };
}

/**
 * L2A-20 : la même ressource prise au même moment par un AUTRE projet, ou une personne en congé pendant une tâche du
 * projet. Signal seulement ; une erreur de lecture n'empêche jamais d'afficher le Gantt.
 */
async function conflitsAutresProjets(projectId: string, tasks: { dateDebut: Date; dateFin: Date }[]): Promise<Overload[]> {
  if (!tasks.length) return [];
  const debut = new Date(Math.min(...tasks.map((t) => t.dateDebut.getTime())));
  const fin = new Date(Math.max(...tasks.map((t) => t.dateFin.getTime())) + 86_399_000);
  const conflits = await conflitsRessources(debut, fin).catch(() => []);
  const out: Overload[] = [];
  for (const c of conflits) {
    if (c.genre === "INDISPONIBLE") {
      if (c.tache.projectId === projectId) out.push({ resourceNom: c.ressource, taskA: c.tache.tache, taskB: `${c.indispo} (indisponible)` });
    } else if (c.autre) {
      const [ici, ailleurs] = c.tache.projectId === projectId ? [c.tache, c.autre] : c.autre.projectId === projectId ? [c.autre, c.tache] : [null, null];
      if (ici && ailleurs) out.push({ resourceNom: c.ressource, taskA: ici.tache, taskB: `${ailleurs.tache} (projet ${ailleurs.projet})` });
    }
  }
  return out;
}
