import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { AccesRefuse, niveau } from "./permissions";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";

/**
 * Restriction « projets assignés » (étape 0 R10) appliquée côté serveur : un rôle au niveau
 * « assignes » (CHARGE_PROJET) ne lit ni n'écrit que les projets dont il est responsable.
 * Audit 2e organisation (C3) : pour TOUS les rôles (ADMIN et SUPERADMIN compris), l'objet visé est d'abord relu par
 * le client de l'organisation courante ; absent = « introuvable ». Avant, un rôle non restreint passait sans requête :
 * une autre compagnie obtenait le lien public signé (/suivi/<id>/<sig>) d'un projet qui n'est pas le sien.
 * Une seule lecture légère par appel. Refus = AccesRefuse (message affiché par action()).
 */
type Utilisateur = { id: string; role: Role };

const restreint = (user: Utilisateur) => niveau(user.role, "projets") === "assignes";

const introuvable = (quoi: string) => new AccesRefuse(`${quoi} introuvable.`);

/**
 * « ok », « introuvable » (aucun projet de cet id dans l'organisation courante) ou « refuse » (rôle restreint, projet
 * dont il n'est pas responsable). Sans id : « ok » pour les rôles non restreints (rien à vérifier, comme avant),
 * « refuse » pour un rôle restreint.
 */
async function accesProjet(user: Utilisateur, projectId: string | null | undefined): Promise<"ok" | "introuvable" | "refuse"> {
  if (!projectId) return restreint(user) ? "refuse" : "ok";
  const { db } = await prismaOrg();
  const p = await db.project.findFirst({ where: { id: String(projectId) }, select: { id: true, responsableId: true } });
  if (!p) return "introuvable";
  return !restreint(user) || p.responsableId === user.id ? "ok" : "refuse";
}

/** true si le projet existe dans l'organisation courante et est visible (rôle restreint : il en est responsable). */
export async function projetVisible(user: Utilisateur, projectId: string | null | undefined): Promise<boolean> {
  return (await accesProjet(user, projectId)) === "ok";
}

export async function exigerProjetVisible(user: Utilisateur, projectId: string | null | undefined): Promise<void> {
  const etat = await accesProjet(user, projectId);
  if (etat === "introuvable") throw introuvable("Projet");
  if (etat === "refuse") throw new AccesRefuse();
}

/**
 * Envoi de fichier (/api/upload) : un rôle restreint à ses projets (CHARGE_PROJET) ne dépose QUE dans un de ses projets,
 * sans autre rattachement (client, lead, dossier, tâche, journal). Les autres rôles : comme avant (true).
 * NB audit 2e organisation : les ids reçus du formulaire ne sont pas vérifiés ici pour les autres rôles (lot à part).
 */
export async function envoiFichierPermis(
  user: Utilisateur,
  liens: { projectId: string | null; clientId: string | null; leadId: string | null; folderId: string | null; scheduleTaskId: string | null; dailyLogId: string | null },
): Promise<boolean> {
  if (!restreint(user)) return true;
  if (!liens.projectId || liens.clientId || liens.leadId || liens.folderId || liens.scheduleTaskId || liens.dailyLogId) return false;
  return projetVisible(user, liens.projectId);
}

/** true pour un rôle restreint à ses projets (il ne remplace jamais le PDF d'une soumission, etc.). */
export const roleRestreintAuxProjets = (user: Utilisateur) => restreint(user);

/** Tâche du Gantt (ScheduleTask) : son projet doit être visible. */
export async function exigerTacheVisible(user: Utilisateur, taskId: string): Promise<void> {
  const { db } = await prismaOrg();
  const t = await db.scheduleTask.findUnique({ where: { id: String(taskId) }, select: { projectId: true } });
  if (!t) throw introuvable("Tâche");
  if (restreint(user)) await exigerProjetVisible(user, t.projectId);
}

/** Dépendance du Gantt : le projet de sa tâche prédécesseur doit être visible. */
export async function exigerDependanceVisible(user: Utilisateur, dependanceId: string): Promise<void> {
  const { db } = await prismaOrg();
  const d = await db.taskDependency.findUnique({ where: { id: String(dependanceId) }, select: { predecessor: { select: { projectId: true } } } });
  if (!d) throw introuvable("Dépendance");
  if (restreint(user)) await exigerProjetVisible(user, d.predecessor.projectId);
}

/** Affectation de ressource : le projet de sa tâche doit être visible. */
export async function exigerAffectationVisible(user: Utilisateur, affectationId: string): Promise<void> {
  const { db } = await prismaOrg();
  const a = await db.taskAssignment.findUnique({ where: { id: String(affectationId) }, select: { task: { select: { projectId: true } } } });
  if (!a) throw introuvable("Affectation");
  if (restreint(user)) await exigerProjetVisible(user, a.task.projectId);
}

/**
 * Tâche (Todo) : celle d'un projet visible, ou une tâche personnelle (sans client, lead ni projet)
 * qu'il a créée ou qui lui est assignée.
 */
export async function exigerTodoVisible(user: Utilisateur, todoId: string): Promise<void> {
  const { db } = await prismaOrg();
  const t = await db.todo.findUnique({
    where: { id: String(todoId) },
    select: { projectId: true, clientId: true, leadId: true, createdById: true, assignedToId: true, assignations: { select: { userId: true } } },
  });
  if (!t) throw introuvable("Tâche");
  if (!restreint(user)) return;
  if (t.projectId) return exigerProjetVisible(user, t.projectId);
  const sienne = t.createdById === user.id || t.assignedToId === user.id || t.assignations.some((a) => a.userId === user.id);
  if (t.clientId || t.leadId || !sienne) throw new AccesRefuse();
}

/**
 * Document servi par /api/files : pour un rôle restreint, celui d'un projet visible ou une pièce jointe
 * d'un message du chat dans un canal dont il est membre. Rien d'autre (dossiers libres, clients…).
 */
export async function documentVisible(user: Utilisateur, doc: { id: string; projectId: string | null }): Promise<boolean> {
  if (!restreint(user)) return true;
  if (doc.projectId && (await projetVisible(user, doc.projectId))) return true;
  const pj = await prismaPourOrg(prisma, await getOrgId()).chatPieceJointe.findFirst({
    where: { documentId: doc.id, message: { canal: { membres: { some: { userId: user.id } } } } },
    select: { documentId: true },
  });
  return !!pj;
}
