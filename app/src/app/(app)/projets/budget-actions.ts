"use server";

/**
 * Budget interne d'un projet par poste (carte « Prévu vs réel », outil MCP budget_projet_modifier). Écriture interne :
 * rien n'est envoyé au client. Chaque modification s'inscrit dans la chronologie du projet et au journal d'audit.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { ecrireBudgetProjet, type PosteAEcrire } from "@/lib/projects/budget";

export const modifierBudgetProjet = action({ nom: "projets.budgetModifier", roles: "finance" }, () => async (user, projectId: string, postes: PosteAEcrire[], remplacer: boolean = false) => {
  await exigerProjetVisible(user, projectId);
  const r = await ecrireBudgetProjet(projectId, postes, { remplacer });
  if (!r.ok) return r;
  const { db, orgId } = await prismaOrg();
  await db.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `${r.resume}.`, projectId, userId: user.id } });
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: r.resume.slice(0, 500) });
  revalidatePath(`/projets/${projectId}`);
  revalidatePath("/projets");
  revalidatePath("/devis/prevu-reel");
  return { ok: true as const, resume: r.resume, budget: r.budget };
});
