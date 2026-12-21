"use server";

import { EQUIPE } from "@/lib/equipe";
import { exigerProjetVisible, exigerTodoVisible } from "@/lib/securite/acces-projet";
import { AccesRefuse, niveau } from "@/lib/securite/permissions";
import { action } from "@/server/action";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";
import { membreDe } from "@/lib/organisation/membres";
import { prismaOrg } from "@/lib/organisation/db";
import { premierIntrouvable } from "@/lib/organisation/exiger";
import { recordAudit } from "@/lib/audit";
import { estTacheSuivi } from "@/lib/leads/tache-suivi";
import { todoStatusLabel } from "@/lib/labels";
import type { TodoStatus } from "@prisma/client";

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

const todoSchema = z.object({
  titre: z.string().trim().min(1, "Le titre est requis").max(200),
  description: z.string().trim().max(2000).optional(),
  echeance: z.string().trim().optional(),
  priorite: z.enum(["BASSE", "NORMALE", "HAUTE"]),
  assignedToId: z.string().trim().optional(),
  clientId: z.string().trim().optional(),
  leadId: z.string().trim().optional(),
  projectId: z.string().trim().optional(),
});

function n(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}
function date(v: string | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function revalidateLinks(t: { clientId?: string | null; leadId?: string | null; projectId?: string | null }) {
  revalidatePath("/taches");
  revalidatePath("/dashboard");
  if (t.clientId) revalidatePath(`/clients/${t.clientId}`);
  if (t.leadId) revalidatePath(`/leads/${t.leadId}`);
  if (t.projectId) revalidatePath(`/projets/${t.projectId}`);
}

export const createTodo = action({ nom: "taches.createTodo", roles: "connecte" }, () => async (user, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const parsed = todoSchema.safeParse({
    titre: formData.get("titre"),
    description: formData.get("description") ?? "",
    echeance: formData.get("echeance") ?? "",
    priorite: formData.get("priorite") ?? "NORMALE",
    assignedToId: formData.get("assignedToId") ?? "",
    clientId: formData.get("clientId") ?? "",
    leadId: formData.get("leadId") ?? "",
    projectId: formData.get("projectId") ?? "",
  });
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;
  // Chargé de projet : tâche d'un de ses projets, ou tâche personnelle (jamais liée à un client ou un lead).
  if (niveau(user.role, "projets") === "assignes") {
    if (d.clientId || d.leadId) throw new AccesRefuse();
    if (d.projectId) await exigerProjetVisible(user, d.projectId);
  }
  // Audit 2e organisation (M1) : client, lead et projet reçus vérifiés dans l'organisation avant l'écriture.
  const introuvable = await premierIntrouvable(db, [
    ["client", n(d.clientId), "Client"],
    ["lead", n(d.leadId), "Lead"],
    ["project", n(d.projectId), "Projet"],
  ]);
  if (introuvable) return { ok: false, error: introuvable };
  // Tâche PARTAGÉE : toutes les personnes cochées ; la première = responsable principal. Aucune → soi.
  const assignes = assignesDu(formData);
  if (!assignes.length) assignes.push(user.id);
  if (!(await assignesValides(assignes))) return { ok: false, error: "Collègue introuvable ou inactif." };
  const todo = await db.todo.create({
    data: {
      organizationId: orgId,
      titre: d.titre,
      description: n(d.description),
      echeance: date(d.echeance),
      priorite: d.priorite,
      assignedToId: assignes[0],
      assignations: { create: assignes.map((userId) => ({ organizationId: orgId, userId })) },
      createdById: user.id,
      clientId: n(d.clientId),
      leadId: n(d.leadId),
      projectId: n(d.projectId),
    },
  });
  // Une seule tâche de suivi par lead (phase 3) : un rappel 📞… créé ici (bouton « Rappel dans… » du bilan) remplace les
  // autres tâches de suivi automatiques ouvertes du lead. Les tâches écrites à la main (sans pictogramme) restent.
  if (todo.leadId && !todo.projectId && estTacheSuivi(todo)) {
    const autres = (await db.todo.findMany({
      where: { leadId: todo.leadId, projectId: null, statut: { not: "FAIT" }, id: { not: todo.id } },
      select: { id: true, titre: true, origine: true },
    })).filter(estTacheSuivi).map((t) => t.id);
    if (autres.length) await db.todo.updateMany({ where: { id: { in: autres } }, data: { statut: "FAIT" } });
  }
  // Cloche : tâche assignée par un collègue (jamais à soi-même).
  if (assignes.some((id) => id !== user.id)) {
    const { notifier } = await import("@/lib/notifications/cloche");
    await notifier({
      type: "tache", titre: `${user.name ?? "Un collègue"} t'a assigné : ${todo.titre}`.slice(0, 160), pour: assignes, sauf: user.id,
      href: todo.projectId ? `/projets/${todo.projectId}` : todo.leadId ? `/leads/${todo.leadId}` : todo.clientId ? `/clients/${todo.clientId}` : "/taches",
    });
  }
  await recordAudit({
    entityType: "TODO",
    entityId: todo.id,
    action: "CREATE",
    user,
    summary: `Tâche « ${todo.titre} » créée`,
  });
  revalidateLinks(todo);
  return { ok: true, id: todo.id };
});

const todoUpdateSchema = z.object({
  titre: z.string().trim().min(1, "Le titre est requis").max(200),
  description: z.string().trim().max(2000).optional(),
  echeance: z.string().trim().optional(),
  priorite: z.enum(["BASSE", "NORMALE", "HAUTE"]),
  assignedToId: z.string().trim().optional(),
});

/** Les personnes assignées doivent être des comptes actifs (sinon la tâche disparaîtrait des listes). */
async function assignesValides(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const n = await prisma.user.count({ where: { id: { in: ids }, active: true, ...EQUIPE, ...membreDe(await getOrgId()) } });
  return n === ids.length;
}

/** Personnes cochées (champ `assignedToId` répété), sans doublon ni vide, dans l'ordre. */
function assignesDu(formData: FormData): string[] {
  return [...new Set(formData.getAll("assignedToId").map((v) => String(v).trim()).filter(Boolean))].slice(0, 20);
}

export const updateTodo = action({ nom: "taches.updateTodo", roles: "connecte" }, () => async (user, id: string, formData: FormData): Promise<ActionResult> => {
  await exigerTodoVisible(user, id);
  const parsed = todoUpdateSchema.safeParse({
    titre: formData.get("titre"),
    description: formData.get("description") ?? undefined,
    echeance: formData.get("echeance") ?? "",
    priorite: formData.get("priorite") ?? "NORMALE",
    assignedToId: formData.get("assignedToId") ?? undefined,
  });
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;
  // Description et personnes : modifiées seulement si le formulaire les contient.
  let assignes: string[] | null = null;
  if (formData.has("assignesPresents")) {
    assignes = assignesDu(formData);
    if (!assignes.length) assignes = [user.id];
    if (!(await assignesValides(assignes))) return { ok: false, error: "Collègue introuvable ou inactif." };
  }
  const { db, orgId } = await prismaOrg();
  const todo = await db.$transaction(async (tx) => {
    if (assignes) {
      await tx.todoAssignation.deleteMany({ where: { todoId: id, userId: { notIn: assignes } } });
      await tx.todoAssignation.createMany({ data: assignes.map((userId) => ({ organizationId: orgId, todoId: id, userId })), skipDuplicates: true });
    }
    return tx.todo.update({
      where: { id },
      data: {
        titre: d.titre,
        echeance: date(d.echeance),
        priorite: d.priorite,
        ...(formData.has("description") ? { description: n(d.description) } : {}),
        ...(assignes ? { assignedToId: assignes[0] } : {}),
      },
    });
  });
  await recordAudit({
    entityType: "TODO",
    entityId: id,
    action: "UPDATE",
    user,
    summary: `Tâche « ${todo.titre} » modifiée`,
  });
  revalidateLinks(todo);
  return { ok: true, id };
});

export const setTodoStatus = action({ nom: "taches.setTodoStatus", roles: "connecte" }, () => async (user, id: string, statut: TodoStatus): Promise<ActionResult & { leadSansSuite?: { id: string; titre: string } }> => {
  const { db } = await prismaOrg();
  await exigerTodoVisible(user, id);
  const before = await db.todo.findUnique({ where: { id } });
  const todo = await db.todo.update({ where: { id }, data: { statut } });
  if (before && before.statut !== statut) {
    await recordAudit({
      entityType: "TODO",
      entityId: id,
      action: "UPDATE",
      user,
      summary: `« ${todo.titre} » : ${todoStatusLabel[before.statut]} → ${todoStatusLabel[statut]}`,
    });
  }
  revalidateLinks(todo);
  // Tâche d'un lead cochée et plus rien de prévu pour lui (phase 3 des relances) : l'écran propose de prévoir la suite.
  if (statut === "FAIT" && todo.leadId) {
    const lead = await db.lead.findUnique({ where: { id: todo.leadId }, select: { id: true, title: true, stage: true, rdvAt: true } });
    if (lead) {
      const { prochainsPas } = await import("@/lib/leads/prochain-pas");
      const pas = (await prochainsPas([lead])).get(lead.id);
      if (pas?.niveau === "aucun") return { ok: true, leadSansSuite: { id: lead.id, titre: lead.title } };
    }
  }
  return { ok: true };
});

export const deleteTodo = action({ nom: "taches.deleteTodo", roles: "connecte" }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await exigerTodoVisible(user, id);
  const todo = await db.todo.delete({ where: { id } });
  await recordAudit({
    entityType: "TODO",
    entityId: id,
    action: "DELETE",
    user,
    summary: `Tâche « ${todo.titre} » supprimée`,
  });
  revalidateLinks(todo);
  return { ok: true };
});

export const createReminder = action({ nom: "taches.createReminder", roles: "connecte" }, () => async (_user, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const rappelAt = date(String(formData.get("rappelAt") ?? ""));
  const message = String(formData.get("message") ?? "").trim();
  const todoId = (formData.get("todoId") as string) || null;
  const projectId = (formData.get("projectId") as string) || null;
  const leadId = (formData.get("leadId") as string) || null;
  const quoteId = (formData.get("quoteId") as string) || null;
  if (!rappelAt) return { ok: false, error: "Date du rappel requise" };
  // Audit 2e organisation (M1) : chaque lien reçu est vérifié dans l'organisation avant l'écriture.
  const introuvable = await premierIntrouvable(db, [
    ["todo", todoId, "Tâche"],
    ["project", projectId, "Projet"],
    ["lead", leadId, "Lead"],
    ["quote", quoteId, "Soumission"],
  ]);
  if (introuvable) return { ok: false, error: introuvable };
  const rappel = await db.reminder.create({
    data: { organizationId: orgId, rappelAt, message: message || null, todoId, projectId, leadId, quoteId },
  });
  revalidatePath("/taches");
  revalidatePath("/dashboard");
  return { ok: true, id: rappel.id };
});

export const deleteReminder = action({ nom: "taches.deleteReminder", roles: "connecte" }, () => async (_user, id: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await db.reminder.delete({ where: { id } });
  revalidatePath("/taches");
  revalidatePath("/dashboard");
  return { ok: true };
});
