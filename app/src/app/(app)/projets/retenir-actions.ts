"use server";

/** « À retenir / à surveiller » d'un chantier : ajouter, marquer important, retirer. Interne à l'équipe. */
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { MAX_POINTS, MAX_TEXTE, lireARetenir, type PointARetenir } from "@/lib/projects/a-retenir";

const ROLES = rolesPour("projets");

async function ecrire(projectId: string, points: PointARetenir[]) {
  const { db } = await prismaOrg();
  await db.project.update({ where: { id: projectId }, data: { aRetenir: points as unknown as Prisma.InputJsonValue } });
  revalidatePath(`/projets/${projectId}`);
  revalidatePath("/m/jour");
}

export const ajouterARetenir = action({ nom: "projets.aRetenirAjouter", roles: ROLES }, () => async (user, projectId: string, texte: string, important: boolean = false) => {
  await exigerProjetVisible(user, projectId);
  const t = typeof texte === "string" ? texte.trim().slice(0, MAX_TEXTE) : "";
  if (!t) return { ok: false as const, error: "Écris ce qu'il faut retenir." };
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { aRetenir: true } });
  if (!p) return { ok: false as const, error: "Projet introuvable." };
  const points = lireARetenir(p.aRetenir);
  if (points.length >= MAX_POINTS) return { ok: false as const, error: `${MAX_POINTS} points au maximum : retire ceux qui ne servent plus.` };
  const point: PointARetenir = { id: randomUUID(), texte: t, important: important === true, creeLe: new Date().toISOString(), par: user.name ?? null };
  await ecrire(projectId, [...points, point]);
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `À retenir${point.important ? " (important)" : ""} : ${t.slice(0, 120)}` });
  return { ok: true as const, id: point.id };
});

/** Modifie un point (texte ou importance) ; `retirer: true` le supprime. */
export const modifierARetenir = action({ nom: "projets.aRetenirModifier", roles: ROLES }, () => async (user, projectId: string, id: string, o: { texte?: string; important?: boolean; retirer?: boolean }) => {
  await exigerProjetVisible(user, projectId);
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { aRetenir: true } });
  if (!p) return { ok: false as const, error: "Projet introuvable." };
  const points = lireARetenir(p.aRetenir);
  const cible = points.find((x) => x.id === id);
  if (!cible) return { ok: false as const, error: "Point introuvable." };
  if (o.retirer) {
    await ecrire(projectId, points.filter((x) => x.id !== id));
    await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `À retenir retiré : ${cible.texte.slice(0, 120)}` });
    return { ok: true as const };
  }
  const texte = o.texte !== undefined ? o.texte.trim().slice(0, MAX_TEXTE) : cible.texte;
  if (!texte) return { ok: false as const, error: "Le texte ne peut pas être vide." };
  await ecrire(projectId, points.map((x) => (x.id === id ? { ...x, texte, important: o.important ?? x.important } : x)));
  return { ok: true as const };
});
