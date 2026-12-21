"use server";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import * as portailOperatrice from "@/lib/portail/operatrice";

/** Gestion des sous-traitants attitrés à un projet — réservé ADMIN (+ SUPERADMIN, toujours admis). */
const ROLES = ["ADMIN"] as const;

const jour = (v: string | null | undefined): Date | null => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T05:00:00Z`); // minuit à Québec (heure normale) : l'accès commence en début de journée
  return Number.isNaN(d.getTime()) ? null : d;
};

export const attribuerSousTraitant = action({ nom: "portail.attribuer", roles: [...ROLES] }, () => async (
  user,
  projectId: string,
  sousTraitantId: string,
  debut: string,
  fin: string,
): Promise<ResultatAction> => {
  const d = jour(debut) ?? new Date();
  const f = fin ? jour(fin) : null;
  if (fin && !f) return { ok: false, error: "Date de fin invalide." };
  const r = await portailOperatrice.attribuer(user, { projectId, sousTraitantId, debut: d, fin: f });
  revalidatePath(`/projets/${projectId}`);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
});

export const retirerSousTraitant = action({ nom: "portail.retirer", roles: [...ROLES] }, () => async (user, attributionId: string): Promise<ResultatAction> => {
  const r = await portailOperatrice.retirerAttribution(user, attributionId);
  if (r.projectId) revalidatePath(`/projets/${r.projectId}`);
  return { ok: r.ok, error: r.error };
});

export const confierTachesSousTraitant = action({ nom: "portail.confier-taches", roles: [...ROLES] }, () => async (
  user,
  projectId: string,
  sousTraitantId: string,
  taskIds: string[],
): Promise<ResultatAction> => {
  if (!Array.isArray(taskIds) || taskIds.some((t) => typeof t !== "string")) return { ok: false, error: "Liste invalide." };
  await portailOperatrice.confierTaches(user, projectId, sousTraitantId, taskIds);
  revalidatePath(`/projets/${projectId}`);
  return { ok: true };
});

export const approuverAvancement = action({ nom: "portail.approuver", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ResultatAction> => {
  const r = await portailOperatrice.approuverDeclaration(user, id);
  if (r.projectId) revalidatePath(`/projets/${r.projectId}`);
  return { ok: r.ok, error: r.error };
});

export const refuserAvancement = action({ nom: "portail.refuser", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, motif: string): Promise<ResultatAction> => {
  const r = await portailOperatrice.refuserDeclaration(user, id, typeof motif === "string" ? motif : "");
  if (r.projectId) revalidatePath(`/projets/${r.projectId}`);
  return { ok: r.ok, error: r.error };
});

export const repondreSignalementSt = action({ nom: "portail.signalement.repondre", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, texte: string): Promise<ResultatAction> => {
  const r = await portailOperatrice.repondreSignalement(user, id, typeof texte === "string" ? texte : "");
  if (r.projectId) revalidatePath(`/projets/${r.projectId}`);
  return { ok: r.ok, error: r.error };
});

export const resoudreSignalementSt = action({ nom: "portail.signalement.resoudre", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ResultatAction> => {
  const r = await portailOperatrice.resoudreSignalement(user, id);
  if (r.projectId) revalidatePath(`/projets/${r.projectId}`);
  return { ok: r.ok, error: r.error };
});
