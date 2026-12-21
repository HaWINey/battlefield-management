"use server";

/**
 * L9-10 (vague 22) — Conditions du début des travaux : ajouter, modifier, retirer ; ajouter les conditions habituelles
 * d'un projet (geste de l'équipe, jamais automatique). Interne : rien n'est envoyé, aucun service externe, aucun statut
 * de projet bloqué. Pont MCP : lib/mcp/pont/modules/conditions_billets.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { conditionsSuggerees, nomCondition, normaliserCondition, projetExterieur, type ConditionNormalisee, type EntreeCondition } from "./conditions-debut";
import { versConditionNormalisee } from "./conditions-debut-serveur";

const ROLES = rolesPour("projets");
const MAX_CONDITIONS = 20;

const versDate = (j: string | null) => (j ? new Date(`${j}T00:00:00.000Z`) : null);
const donnees = (c: ConditionNormalisee) => ({ ...c, obtenueLe: versDate(c.obtenueLe), valideJusquau: versDate(c.valideJusquau) });

function rafraichir(projectId: string) {
  revalidatePath(`/projets/${projectId}`);
  revalidatePath("/projets");
}

/** La pièce jointe doit être un document de CE projet (organisation courante). */
async function documentDuProjet(documentId: string | null, projectId: string): Promise<boolean> {
  if (!documentId) return true;
  const { db } = await prismaOrg();
  return !!(await db.document.findFirst({ where: { id: documentId, projectId }, select: { id: true } }));
}

export const ajouterConditionDebut = action({ nom: "projets.conditionDebutAjouter", roles: ROLES }, () => async (user, projectId: string, entree: EntreeCondition) => {
  await exigerProjetVisible(user, projectId);
  const n = normaliserCondition(entree ?? {});
  if (!n.ok) return { ok: false as const, error: n.error };
  if (!(await documentDuProjet(n.c.documentId, projectId))) return { ok: false as const, error: "Pièce jointe introuvable dans ce projet." };
  const { db, orgId } = await prismaOrg();
  if ((await db.conditionDebut.count({ where: { projectId } })) >= MAX_CONDITIONS) return { ok: false as const, error: `${MAX_CONDITIONS} conditions au maximum.` };
  const c = await db.conditionDebut.create({ data: { organizationId: orgId, projectId, creeParId: user.id, ...donnees(n.c) }, select: { id: true } });
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Condition du début ajoutée : ${nomCondition(n.c)}` });
  rafraichir(projectId);
  return { ok: true as const, id: c.id };
});

/** Modifie une condition (champs donnés seulement ; null efface) ; `retirer: true` la supprime. */
export const modifierConditionDebut = action({ nom: "projets.conditionDebutModifier", roles: ROLES }, () => async (user, conditionId: string, entree: EntreeCondition & { retirer?: boolean }) => {
  const { db } = await prismaOrg();
  const actuelle = await db.conditionDebut.findFirst({ where: { id: String(conditionId) } });
  if (!actuelle) return { ok: false as const, error: "Condition introuvable." };
  await exigerProjetVisible(user, actuelle.projectId);
  const base = versConditionNormalisee(actuelle);
  if (entree?.retirer === true) {
    await db.conditionDebut.delete({ where: { id: actuelle.id } });
    await recordAudit({ entityType: "PROJECT", entityId: actuelle.projectId, action: "UPDATE", user, summary: `Condition du début retirée : ${nomCondition(base)}` });
    rafraichir(actuelle.projectId);
    return { ok: true as const };
  }
  const champs: EntreeCondition & { retirer?: boolean } = { ...(entree ?? {}) };
  delete champs.retirer;
  const n = normaliserCondition(champs, base);
  if (!n.ok) return { ok: false as const, error: n.error };
  if (n.c.documentId !== base.documentId && !(await documentDuProjet(n.c.documentId, actuelle.projectId))) return { ok: false as const, error: "Pièce jointe introuvable dans ce projet." };
  await db.conditionDebut.update({ where: { id: actuelle.id }, data: donnees(n.c) });
  if (n.c.statut !== base.statut)
    await recordAudit({ entityType: "PROJECT", entityId: actuelle.projectId, action: "UPDATE", user, summary: `Condition du début « ${nomCondition(n.c)} » : ${base.statut} → ${n.c.statut}${n.c.numero ? ` (n° ${n.c.numero})` : ""}` });
  rafraichir(actuelle.projectId);
  return { ok: true as const };
});

/** Ajoute les conditions habituelles absentes (extérieur : Info-Excavation + permis ; sinon : permis), statut « À faire ». */
export const ajouterConditionsHabituelles = action({ nom: "projets.conditionsDebutHabituelles", roles: ROLES }, () => async (user, projectId: string) => {
  await exigerProjetVisible(user, projectId);
  const { db, orgId } = await prismaOrg();
  const p = await db.project.findFirst({ where: { id: projectId }, select: { secteur: true, quotes: { select: { typeSoumission: true } } } });
  if (!p) return { ok: false as const, error: "Projet introuvable." };
  const existantes = await db.conditionDebut.findMany({ where: { projectId }, select: { type: true } });
  const types = conditionsSuggerees(projetExterieur({ secteur: p.secteur, typesSoumission: p.quotes.map((q) => q.typeSoumission) }), existantes.map((e) => e.type));
  if (!types.length) return { ok: true as const, ajoutees: 0 };
  await db.conditionDebut.createMany({ data: types.map((type) => ({ organizationId: orgId, projectId, type, statut: "A_FAIRE", creeParId: user.id })) });
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Conditions du début ajoutées : ${types.join(", ")}` });
  rafraichir(projectId);
  return { ok: true as const, ajoutees: types.length };
});
