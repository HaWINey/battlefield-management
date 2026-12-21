"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { action, type ResultatAction } from "@/server/action";
import { recalculerLot } from "@/lib/historique/depot";
import { planifierExtraction, relancerDocument, RelanceRefusee } from "@/lib/historique/extraction";
import { corrigerDocument, deciderDocument, marquerVersion, RevisionRefusee, validerSansAlerte, type Decision } from "@/lib/historique/revision-donnees";
import { correctionSchema, parserFiltres } from "@/lib/historique/revision";

const ROLES = ["ADMIN", "OFFICE"] as const;

/** Nouveau lot d'import (« historique.creer » → fonction import_historique). */
export const creerLot = action({ nom: "historique.creer", roles: [...ROLES] }, () => async (user, formData: FormData): Promise<ResultatAction> => {
  const orgId = await getOrgId();
  const nom = String(formData.get("nom") ?? "").trim().slice(0, 120) || `Import du ${new Date().toLocaleDateString("fr-CA")}`;
  const lot = await prismaPourOrg(prisma, orgId).importHistorique.create({ data: { organizationId: orgId, nom, creeParId: user.id } });
  redirect(`/estimations/historique/${lot.id}`);
});

/**
 * « Lancer l'analyse » = confirmation du devis. Refusé si une enveloppe serait dépassée ou si un autre lot de
 * l'organisation est déjà en analyse (un seul à la fois). Le lot passe EN_ATTENTE et le job EXTRACTION_HISTORIQUE est planifié.
 */
export const lancerAnalyse = action({ nom: "historique.lancer", roles: [...ROLES] }, () => async (user, importId: string): Promise<ResultatAction> => {
  const orgId = await getOrgId();
  const db = prismaPourOrg(prisma, orgId);
  const lot = await db.importHistorique.findUnique({ where: { id: importId, organizationId: orgId }, select: { statut: true, nom: true } });
  if (!lot) return { ok: false, error: "Lot introuvable." };
  if (lot.statut !== "OUVERT") return { ok: false, error: "Ce lot est déjà lancé." };
  const autre = await db.importHistorique.findFirst({ where: { organizationId: orgId, statut: { in: ["EN_ATTENTE", "EN_ANALYSE"] }, id: { not: importId } }, select: { nom: true } });
  if (autre) return { ok: false, error: `Un seul lot en analyse à la fois : « ${autre.nom} » n'est pas terminé.` };
  const devis = await recalculerLot(orgId, importId);
  if (devis.fichiers === 0) return { ok: false, error: "Aucun fichier dans ce lot." };
  if (devis.depasse) return { ok: false, error: "L'analyse dépasserait votre enveloppe d'import (pages ou budget IA) : demandez une recharge ou retirez des fichiers." };
  await db.importHistorique.update({
    where: { id: importId, organizationId: orgId },
    data: { statut: devis.aAnalyser === 0 ? "A_REVISER" : "EN_ATTENTE", lanceLe: new Date(), lanceParId: user.id, devis: devis as unknown as Prisma.InputJsonValue },
  });
  await planifierExtraction(orgId, importId);
  await recordAudit({ entityType: "ORGANISATION", entityId: importId, action: "UPDATE", user: { id: user.id, name: user.name, email: user.email }, summary: `Import de l'historique : analyse lancée : ${devis.aAnalyser} document(s), ~${devis.pagesIa} page(s), ~${devis.coutEstimeUsd} $ US estimés` });
  revalidatePath(`/estimations/historique/${importId}`);
  return { ok: true };
});

/**
 * Reprend l'analyse d'un lot en pause (enveloppe rechargée, fonction réactivée) ou resté sans job actif. L'enveloppe est
 * revérifiée par le job lui-même : s'il manque encore de quoi payer, le lot repasse en pause avec la raison.
 */
export const reprendreAnalyse = action({ nom: "historique.reprendre", roles: [...ROLES] }, () => async (user, importId: string): Promise<ResultatAction> => {
  const orgId = await getOrgId();
  const db = prismaPourOrg(prisma, orgId);
  const lot = await db.importHistorique.findUnique({ where: { id: importId, organizationId: orgId }, select: { statut: true } });
  if (!lot) return { ok: false, error: "Lot introuvable." };
  if (!["EN_PAUSE", "EN_ATTENTE", "EN_ANALYSE"].includes(lot.statut)) return { ok: false, error: "Ce lot n'est pas en analyse." };
  const autre = await db.importHistorique.findFirst({ where: { organizationId: orgId, statut: { in: ["EN_ATTENTE", "EN_ANALYSE"] }, id: { not: importId } }, select: { nom: true } });
  if (autre) return { ok: false, error: `Un seul lot en analyse à la fois : « ${autre.nom} » n'est pas terminé.` };
  const r = await planifierExtraction(orgId, importId);
  if (r.enAttente === 0) return { ok: false, error: "Aucun document n'attend l'analyse." };
  await recordAudit({ entityType: "ORGANISATION", entityId: importId, action: "UPDATE", user: { id: user.id, name: user.name, email: user.email }, summary: `Import de l'historique : analyse reprise (${r.enAttente} document(s))` });
  revalidatePath(`/estimations/historique/${importId}`);
  return { ok: true };
});

/** Relance l'extraction IA d'un document (échec, ignoré, ou à réviser) : ses pages sont comptées de nouveau. */
export const relancerDocumentAction = action({ nom: "historique.relancer", roles: [...ROLES] }, () => async (user, documentId: string): Promise<ResultatAction> => {
  const orgId = await getOrgId();
  try {
    await relancerDocument(orgId, documentId);
  } catch (e) {
    if (e instanceof RelanceRefusee) return { ok: false, error: e.message };
    throw e;
  }
  const doc = await prismaPourOrg(prisma, orgId).documentHistorique.findUnique({ where: { id: documentId, organizationId: orgId }, select: { importId: true, nom: true } });
  await recordAudit({ entityType: "ORGANISATION", entityId: doc?.importId ?? documentId, action: "UPDATE", user: { id: user.id, name: user.name, email: user.email }, summary: `Import de l'historique : extraction relancée pour « ${doc?.nom ?? documentId} »` });
  if (doc) revalidatePath(`/estimations/historique/${doc.importId}`);
  return { ok: true };
});

// ─── Révision humaine (lot H3) ────────────────────────────────────────────────

function refus(e: unknown): ResultatAction {
  if (e instanceof RevisionRefusee) return { ok: false, error: e.message };
  throw e;
}

/** Valider / Rejeter / Marquer à revoir un document (qui et quand gardés). Rouvrir un document décidé = « à revoir ». */
export const deciderDocumentAction = action({ nom: "historique.decider", roles: [...ROLES] }, () => async (user, documentId: string, decision: Decision, note: string | null = null): Promise<ResultatAction> => {
  if (!["VALIDE", "REJETE", "A_REVOIR"].includes(decision)) return { ok: false, error: "Décision inconnue." };
  const orgId = await getOrgId();
  try {
    await deciderDocument(orgId, user.id, documentId, decision, note);
  } catch (e) {
    return refus(e);
  }
  revalidatePath("/estimations/historique/revision");
  return { ok: true };
});

/** Enregistre les corrections en ligne d'un document à réviser (en-têtes, lignes, observations). */
export const corrigerDocumentAction = action({ nom: "historique.corriger", roles: [...ROLES] }, () => async (user, brut: unknown): Promise<ResultatAction & { nbAlertes?: number }> => {
  const lu = correctionSchema.safeParse(brut);
  if (!lu.success) return { ok: false, error: lu.error.issues[0]?.message ?? "Correction invalide." };
  const orgId = await getOrgId();
  try {
    const r = await corrigerDocument(orgId, user.id, lu.data);
    revalidatePath(`/estimations/historique/revision/${lu.data.documentId}`);
    return { ok: true, nbAlertes: r.nbAlertes };
  } catch (e) {
    return refus(e);
  }
});

/** « Valider les N documents sans alerte » (filtres type et lot de la file). */
export const validerSansAlerteAction = action({ nom: "historique.validerLot", roles: [...ROLES] }, () => async (user, type: string | null = null, lot: string | null = null): Promise<ResultatAction & { n?: number }> => {
  const orgId = await getOrgId();
  const f = parserFiltres({ type: type ?? undefined, lot: lot ?? undefined });
  const n = await validerSansAlerte(orgId, user.id, { type: f.type, lot: f.lot });
  await recordAudit({ entityType: "ORGANISATION", entityId: f.lot ?? orgId, action: "UPDATE", user: { id: user.id, name: user.name, email: user.email }, summary: `Import de l'historique : ${n} document(s) sans alerte validé(s) en lot` });
  revalidatePath("/estimations/historique/revision");
  return { ok: true, n };
});

/** « Ce document est une ancienne version de… » (null : il compte de nouveau). */
export const marquerVersionAction = action({ nom: "historique.version", roles: [...ROLES] }, () => async (user, documentId: string, versionDeId: string | null): Promise<ResultatAction> => {
  const orgId = await getOrgId();
  try {
    await marquerVersion(orgId, documentId, versionDeId);
  } catch (e) {
    return refus(e);
  }
  revalidatePath(`/estimations/historique/revision/${documentId}`);
  return { ok: true };
});
