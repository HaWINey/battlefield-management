/**
 * « Rendu final » (lot 2 multi-soumissions, décision de l'admin : aux DEUX niveaux) : un rendu IA retenu sur l'estimation
 * (donc sur la soumission qui en sort : premier dans le PDF) et un sur le projet. À la signature, celui de l'estimation
 * devient celui du projet s'il n'en a pas (au mieux, sans bloquer la signature).
 * Seuls les rendus du dossier (lead, client, leads du client) sont acceptés. Lectures/écritures par prismaOrg().
 */
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { rendusDuDossier, type RenduDossier } from "@/lib/rendus/lister";
import { idsAvecFinal, ordreAvecFinal } from "@/lib/rendus/regles";
import { MAX_RENDUS_SOUMISSION } from "@/lib/soumission-rendus-texte";

export type CibleFinal = { estimationId: string } | { projectId: string };

/** Dossier (lead + client) d'une estimation : le client vient du lead s'il n'est pas posé. */
async function dossierEstimation(id: string) {
  const db = (await prismaOrg()).db;
  const e = await db.estimate.findUnique({ where: { id }, select: { id: true, leadId: true, clientId: true, renduIds: true, renduFinalId: true, statut: true } });
  if (!e) return null;
  const clientId = e.clientId ?? (e.leadId ? (await db.lead.findUnique({ where: { id: e.leadId }, select: { clientId: true } }))?.clientId ?? null : null);
  return { ...e, clientId };
}

/** Rendus du dossier d'un projet (son lead, son client, les leads de ce client ; ceux enregistrés au projet ont son client). */
export async function rendusDuProjet(projectId: string): Promise<RenduDossier[]> {
  const p = await (await prismaOrg()).db.project.findUnique({ where: { id: projectId }, select: { leadId: true, clientId: true } });
  return p ? rendusDuDossier({ leadId: p.leadId, clientId: p.clientId }) : [];
}

/**
 * Choisit (documentId) ou enlève (null) le rendu final d'une estimation ou d'un projet. Estimation encore modifiable :
 * le rendu final passe aussi en tête des rendus joints à la soumission (4 au plus). Verrouillée : seul le choix est
 * noté (il passera au projet à la signature) — le PDF déjà envoyé ne change pas.
 */
export async function choisirRenduFinal(cible: CibleFinal, documentId: string | null): Promise<{ ok: true; renduFinalId: string | null; renduIds?: string[]; note?: string } | { ok: false; error: string }> {
  const db = (await prismaOrg()).db;
  if ("estimationId" in cible) {
    const e = await dossierEstimation(cible.estimationId);
    if (!e) return { ok: false, error: "Estimation introuvable." };
    if (documentId && !(await rendusDuDossier({ leadId: e.leadId, clientId: e.clientId })).some((r) => r.id === documentId)) {
      return { ok: false, error: "Ce rendu n'est pas dans le dossier de l'estimation (rendus du lead, du client et de ses leads seulement)." };
    }
    const verrou = e.statut === "VERROUILLE";
    const renduIds = documentId && !verrou ? idsAvecFinal(e.renduIds, documentId, MAX_RENDUS_SOUMISSION) : e.renduIds;
    await db.estimate.update({ where: { id: e.id }, data: { renduFinalId: documentId, renduIds } });
    return {
      ok: true, renduFinalId: documentId, renduIds,
      ...(verrou && documentId ? { note: "Estimation verrouillée (soumission envoyée) : le PDF envoyé ne change pas ; le rendu final passera au projet à la signature." } : {}),
    };
  }
  const p = await db.project.findUnique({ where: { id: cible.projectId }, select: { id: true } });
  if (!p) return { ok: false, error: "Projet introuvable." };
  if (documentId && !(await rendusDuProjet(p.id)).some((r) => r.id === documentId)) {
    return { ok: false, error: "Ce rendu n'est pas dans le dossier du projet (rendus de son lead et de son client seulement)." };
  }
  await db.project.update({ where: { id: p.id }, data: { renduFinalId: documentId } });
  return { ok: true, renduFinalId: documentId };
}

/**
 * Signature → projet : le rendu final de l'estimation de la soumission devient celui du projet s'il n'en a pas.
 * Au mieux : ne lève jamais (la signature ne doit pas échouer pour une image).
 */
export async function transmettreRenduFinal(quoteId: string, projectId: string): Promise<void> {
  try {
    const db = (await prismaOrg()).db;
    const e = await db.estimate.findFirst({ where: { quoteId, renduFinalId: { not: null } }, orderBy: { version: "desc" }, select: { renduFinalId: true } });
    if (!e?.renduFinalId) return;
    const existe = await db.document.count({ where: { id: e.renduFinalId } });
    if (!existe) return;
    await db.project.updateMany({ where: { id: projectId, renduFinalId: null }, data: { renduFinalId: e.renduFinalId } });
  } catch (err) {
    journal.warn("[rendus] rendu final non transmis au projet", (err as Error).message);
  }
}

/** Ids des rendus finaux (estimations et projets) d'un dossier — pour les mettre en premier sur les fiches. */
export async function rendusFinauxDuDossier(p: { leadId?: string | null; clientId?: string | null }): Promise<Set<string>> {
  const db = (await prismaOrg()).db;
  // Client : aussi les estimations et projets de ses leads.
  const leadIds = p.clientId ? (await db.lead.findMany({ where: { clientId: p.clientId }, select: { id: true } })).map((l) => l.id) : [];
  if (p.leadId) leadIds.push(p.leadId);
  const ou: object[] = [];
  if (leadIds.length) ou.push({ leadId: { in: leadIds } });
  if (p.clientId) ou.push({ clientId: p.clientId });
  if (!ou.length) return new Set();
  const [est, proj] = await Promise.all([
    db.estimate.findMany({ where: { OR: ou, renduFinalId: { not: null } }, select: { renduFinalId: true } }),
    db.project.findMany({ where: { OR: ou, renduFinalId: { not: null } }, select: { renduFinalId: true } }),
  ]);
  return new Set([...est, ...proj].map((x) => x.renduFinalId).filter((x): x is string => !!x));
}

/** Retire un document de toutes les listes de rendus (planches, estimations) et des rendus finaux (avant sa suppression). */
export async function oublierRendu(documentId: string): Promise<void> {
  const db = (await prismaOrg()).db;
  const [planches, estimations] = await Promise.all([
    db.plancheMateriaux.findMany({ where: { renduIds: { has: documentId } }, select: { id: true, renduIds: true } }),
    db.estimate.findMany({ where: { renduIds: { has: documentId } }, select: { id: true, renduIds: true } }),
  ]);
  for (const p of planches) await db.plancheMateriaux.update({ where: { id: p.id }, data: { renduIds: p.renduIds.filter((x) => x !== documentId) } });
  for (const e of estimations) await db.estimate.update({ where: { id: e.id }, data: { renduIds: e.renduIds.filter((x) => x !== documentId) } });
  await db.estimate.updateMany({ where: { renduFinalId: documentId }, data: { renduFinalId: null } });
  await db.project.updateMany({ where: { renduFinalId: documentId }, data: { renduFinalId: null } });
}

/** Rendus d'une fiche avec les rendus finaux (de ses estimations / projets) EN PREMIER, marqués `final`. */
export async function marquerFinaux<T extends { id: string }>(rendus: T[], dossier: { leadId?: string | null; clientId?: string | null }): Promise<(T & { final: boolean })[]> {
  if (!rendus.length) return [];
  const finals = await rendusFinauxDuDossier(dossier);
  return ordreAvecFinal(rendus, finals).map((r) => ({ ...r, final: finals.has(r.id) }));
}
