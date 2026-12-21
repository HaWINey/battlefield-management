"use server";
/**
 * Plan de suivi de la fiche lead (2026-12-05) : agir sur UN envoi automatique prévu — l'envoyer maintenant, le décaler,
 * le sauter ou en modifier le texte. Rien n'est envoyé ici : l'envoi reste fait par le job (mêmes vérifications :
 * client qui a répondu, désabonné, heures de silence).
 */
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { action, type ResultatAction } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { isQuietHours } from "@/lib/orchestrator";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { contientMontant } from "@/lib/courriel/transactionnels";
import { JOBS_PROCHAIN_PAS } from "@/lib/leads/prochain-pas";
import { planSuivi, type PlanSuivi } from "@/lib/leads/plan-suivi";

const ROLES = ["SUPERADMIN", "ADMIN", "OFFICE"] as const;

/** L'envoi prévu (en attente) et son lead ; null s'il est parti, annulé ou n'est pas un envoi de suivi. */
async function envoiPrevu(jobId: string) {
  const { db } = await prismaOrg();
  const job = await db.scheduledJob.findUnique({ where: { id: jobId }, select: { id: true, type: true, status: true, runAt: true, payload: true } });
  if (!job || job.status !== "PENDING" || !(JOBS_PROCHAIN_PAS as readonly string[]).includes(job.type)) return null;
  const leadId = (job.payload as { leadId?: string } | null)?.leadId;
  if (!leadId) return null;
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, title: true } });
  return lead ? { job, lead, db } : null;
}

const INTROUVABLE = "Cet envoi n'est plus prévu (déjà parti ou annulé). Recharge la page.";

function rafraichir(leadId: string) {
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/clients");
}

/** Plan de suivi d'un lead (lecture : fiche et MCP). */
export const lirePlanSuivi = action({ nom: "leads.lirePlanSuivi", roles: [...ROLES] }, () => async (_user, leadId: string): Promise<ResultatAction & { plan?: PlanSuivi }> => {
  const plan = await planSuivi(leadId);
  if (!plan) return { ok: false, error: "Lead introuvable." };
  return { ok: true, plan };
});

/** L'envoi part au prochain passage du répartiteur (1 à 2 min), ou à la fin des heures de silence. */
export const envoyerSuiviMaintenant = action({ nom: "leads.envoyerSuiviMaintenant", roles: [...ROLES] }, () => async (user, jobId: string): Promise<ResultatAction & { message?: string }> => {
  const e = await envoiPrevu(jobId);
  if (!e) return { ok: false, error: INTROUVABLE };
  await e.db.scheduledJob.update({ where: { id: jobId }, data: { runAt: new Date() } });
  await recordAudit({ entityType: "LEAD", entityId: e.lead.id, action: "UPDATE", user, summary: `Envoi de suivi avancé à maintenant pour « ${e.lead.title} »` });
  rafraichir(e.lead.id);
  const silence = isQuietHours(new Date(), process.env.QUIET_HOURS);
  return { ok: true, message: silence ? "Il est passé 20 h : il partira demain matin, à la fin des heures de silence." : "Il part dans les 2 prochaines minutes (sauf si le client a répondu entre-temps)." };
});

/** Nouveau jour (AAAA-MM-JJ, heure de Québec) ; l'heure reste 10 h comme les relances. */
export const decalerSuivi = action({ nom: "leads.decalerSuivi", roles: [...ROLES] }, () => async (user, jobId: string, jour: string): Promise<ResultatAction> => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(jour ?? "");
  if (!m) return { ok: false, error: "Date invalide (AAAA-MM-JJ)." };
  const runAt = instantQuebec(Number(m[1]), Number(m[2]), Number(m[3]), 10);
  if (Number.isNaN(runAt.getTime()) || runAt.getTime() < Date.now()) return { ok: false, error: "Choisis une date à venir." };
  if (runAt.getTime() > Date.now() + 366 * 86_400_000) return { ok: false, error: "Au plus un an d'avance." };
  const e = await envoiPrevu(jobId);
  if (!e) return { ok: false, error: INTROUVABLE };
  await e.db.scheduledJob.update({ where: { id: jobId }, data: { runAt } });
  await recordAudit({ entityType: "LEAD", entityId: e.lead.id, action: "UPDATE", user, summary: `Envoi de suivi décalé au ${jour} (10 h) pour « ${e.lead.title} »` });
  rafraichir(e.lead.id);
  return { ok: true };
});

/** Annule cet envoi seulement ; les suivants restent prévus. */
export const sauterSuivi = action({ nom: "leads.sauterSuivi", roles: [...ROLES] }, () => async (user, jobId: string): Promise<ResultatAction> => {
  const e = await envoiPrevu(jobId);
  if (!e) return { ok: false, error: INTROUVABLE };
  await e.db.scheduledJob.update({ where: { id: jobId }, data: { status: "CANCELLED" } });
  await recordAudit({ entityType: "LEAD", entityId: e.lead.id, action: "UPDATE", user, summary: `Envoi de suivi sauté pour « ${e.lead.title} »` });
  rafraichir(e.lead.id);
  return { ok: true };
});

/** Remplace le texte de cet envoi (le gabarit ne sert plus). Vide = revenir au gabarit. Jamais de montant. */
export const modifierTexteSuivi = action({ nom: "leads.modifierTexteSuivi", roles: [...ROLES] }, () => async (user, jobId: string, texte: string): Promise<ResultatAction> => {
  const t = (texte ?? "").trim();
  if (t.length > 1000) return { ok: false, error: "Texte trop long (1000 caractères au plus)." };
  if (contientMontant(t)) return { ok: false, error: "Pas de prix dans un texto ou un courriel de suivi (convention)." };
  const e = await envoiPrevu(jobId);
  if (!e) return { ok: false, error: INTROUVABLE };
  const payload = { ...((e.job.payload ?? {}) as Record<string, unknown>) };
  if (e.job.type === "SEND_SMS") {
    if (!t) return { ok: false, error: "Le texto ne peut pas être vide." };
    payload.body = t;
  } else if (t) payload.message = t;
  else delete payload.message;
  await e.db.scheduledJob.update({ where: { id: jobId }, data: { payload: payload as Prisma.InputJsonValue } });
  await recordAudit({ entityType: "LEAD", entityId: e.lead.id, action: "UPDATE", user, summary: `Texte d'un envoi de suivi ${t ? "modifié" : "remis au gabarit"} pour « ${e.lead.title} »` });
  rafraichir(e.lead.id);
  return { ok: true };
});
