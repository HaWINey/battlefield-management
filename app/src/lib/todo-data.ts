import type { Todo, Client, Lead, Project, User } from "@prisma/client";
import type { TodoItem } from "@/components/todos/todo-list";

export type TodoWithLinks = Todo & {
  assignedTo?: User | null;
  assignations?: { userId: string; user: { name: string } }[];
  client?: Client | null;
  lead?: Lead | null;
  project?: Project | null;
};

export function toTodoItem(t: TodoWithLinks): TodoItem {
  let contextLabel: string | null = null;
  let contextHref: string | null = null;
  if (t.project) {
    contextLabel = t.project.name;
    contextHref = `/projets/${t.project.id}`;
  } else if (t.client) {
    contextLabel = t.client.name;
    contextHref = `/clients/${t.client.id}`;
  } else if (t.lead) {
    contextLabel = t.lead.title;
    contextHref = `/leads/${t.lead.id}`;
  }
  return {
    id: t.id,
    titre: t.titre,
    description: t.description,
    assignedToId: t.assignedToId,
    echeance: t.echeance ? t.echeance.toISOString() : null,
    priorite: t.priorite,
    statut: t.statut,
    assignedToName: t.assignedTo?.name ?? null,
    // Toutes les personnes : le responsable principal d'abord, puis les autres (tâche partagée).
    assignes: [
      ...(t.assignedToId && t.assignedTo ? [{ id: t.assignedToId, nom: t.assignedTo.name }] : []),
      ...(t.assignations ?? []).filter((a) => a.userId !== t.assignedToId).map((a) => ({ id: a.userId, nom: a.user.name })),
    ],
    contextLabel,
    contextHref,
  };
}

export const todoLinkInclude = {
  assignedTo: true,
  assignations: { include: { user: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
  client: true,
  lead: true,
  project: true,
} as const;
