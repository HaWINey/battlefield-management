/**
 * Envoi d'un texto / courriel au lead (cœur partagé par l'écran Conversations, le connecteur Claude et les envois
 * PLANIFIÉS). Module SANS "use server" : l'appelant a déjà vérifié l'utilisateur (action, MCP) ou tourne dans un job.
 *
 * Envois planifiés (2026-11-26) : job ENVOI_PLANIFIE (ScheduledJob) à l'heure choisie. Règles vérifiées à la
 * planification ET à l'envoi : jamais de prix ; texto entre 8 h et 20 h (heure de Québec), lead qui n'a pas demandé
 * l'arrêt ; au plus 6 mois d'avance. Annulable tant qu'il n'est pas parti.
 */
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { sendText, startChat } from "@/lib/sms";
import { sendEmail } from "@/lib/gmail";
import { contientUnPrix } from "@/lib/marketing/publication";
import { dansHeuresSilence, finHeuresSilence, heureQuebec } from "@/lib/heures-silence";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { journal } from "@/lib/journal";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import type { ContexteEnvoi } from "@/lib/envoi/garde";

export interface ResEnvoi { ok: boolean; error?: string; id?: string }
export type CanalEnvoi = "SMS" | "COURRIEL";
export const TYPE_ENVOI_PLANIFIE = "ENVOI_PLANIFIE";
export interface PayloadEnvoiPlanifie { canal: CanalEnvoi; leadId: string; objet?: string | null; texte: string; par?: string | null }

const REFUS_PRIX = "Refusé : jamais de prix dans un texto ou un courriel (convention du CRM).";
const SIX_MOIS_MS = 183 * 24 * 3600 * 1000;

/** Envoi manuel (écran, MCP, configurateur) par défaut ; `automatique` pour un envoi planifié (job). */
export interface OptionsEnvoiLead { automatique?: boolean; source?: string }

/** Échappe le texte saisi avant de le mettre dans le HTML du courriel (`<`, `>`, `&`, `"`). */
export function echapperHtml(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function contexte(leadId: string, o: OptionsEnvoiLead, defaut: string): ContexteEnvoi {
  return { categorie: "CLIENT_RELATION", leadId, automatique: o.automatique === true, source: o.source ?? defaut };
}

/**
 * Refus de la garde d'envoi (L1-01) : envoi manuel → `{ ok:false, error }` (l'écran / Claude affiche la raison) ;
 * envoi automatique (job) → l'erreur remonte telle quelle (refus définitif, sans réessai). Autre erreur : remonte.
 */
function refusOuLever(e: unknown, o: OptionsEnvoiLead): ResEnvoi {
  if (estEnvoiRefuse(e) && !o.automatique) return { ok: false, error: e.message };
  throw e;
}

/** Envoie un texto au lead (conversation existante ou nouvelle) et le journalise. */
export async function envoyerTexteLead(leadId: string, text: string, opts: OptionsEnvoiLead = {}): Promise<ResEnvoi> {
  const body = text.trim();
  if (!body) return { ok: false, error: "Message vide." };
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId } });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  let chatGuid = lead.chatGuid ?? undefined;
  let providerId: string | undefined;
  if (!chatGuid && !lead.phone) return { ok: false, error: "Lead sans téléphone ni conversation." };
  const envoi = contexte(leadId, opts, "texto manuel au lead");
  try {
    if (chatGuid) ({ providerId } = await sendText(chatGuid, body, envoi));
    else { const r = await startChat(lead.phone!, body, envoi); chatGuid = r.chatGuid; providerId = r.providerId; }
  } catch (e) {
    return refusOuLever(e, opts);
  }

  // L2A-10 : le texto est PARTI. Une erreur du journal n'est plus une erreur d'envoi (sinon le répartiteur réessaie
  // l'envoi planifié = 2e texto au client) : elle est seulement journalisée.
  try {
    await prisma.$transaction([
      (await prismaOrg()).db.leadMessage.create({ data: { organizationId: await getOrgId(), leadId, channel: "SMS", direction: "OUTBOUND", body, aiGenerated: false, providerId: providerId ?? null } }),
      (await prismaOrg()).db.lead.update({ where: { id: leadId }, data: { chatGuid: chatGuid ?? lead.chatGuid, lastContactedAt: new Date(), engagementStatus: lead.engagementStatus === "CONTACTE_AUTO" ? "EN_CONVERSATION" : lead.engagementStatus } }),
      (await prismaOrg()).db.todo.updateMany({ where: { leadId, titre: { startsWith: "✍️" }, statut: { not: "FAIT" } }, data: { statut: "FAIT" } }),
    ]);
  } catch (e) {
    journal.error(`[envoi-lead] texto envoyé au lead ${leadId} mais non journalisé :`, (e as Error).message);
  }
  revalidatePath(`/conversations/${leadId}`);
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

/** Envoie un courriel ordinaire au contact principal du lead et le journalise. */
export async function envoyerCourrielLead(leadId: string, subject: string, text: string, opts: OptionsEnvoiLead = {}): Promise<ResEnvoi> {
  const body = text.trim();
  const subj = subject.trim();
  if (!body) return { ok: false, error: "Message vide." };
  if (!subj) return { ok: false, error: "Objet requis." };
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, include: { contacts: { where: { isPrimary: true }, take: 1 } } });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  const email = lead.contacts[0]?.email;
  if (!email) return { ok: false, error: "Aucune adresse email pour ce lead." };
  const html = echapperHtml(body).replace(/\n/g, "<br>");
  try {
    await sendEmail({ to: email, subject: subj, html, text: body, envoi: contexte(leadId, opts, "courriel manuel au lead") });
  } catch (e) {
    return refusOuLever(e, opts);
  }
  // L2A-10 : courriel parti → une erreur du journal est seulement journalisée (jamais de 2e envoi au réessai).
  try {
    await prisma.$transaction([
      (await prismaOrg()).db.leadMessage.create({ data: { organizationId: await getOrgId(), leadId, channel: "EMAIL", direction: "OUTBOUND", body: `[${subj}]\n${body}`, aiGenerated: false } }),
      (await prismaOrg()).db.lead.update({ where: { id: leadId }, data: { lastContactedAt: new Date() } }),
    ]);
  } catch (e) {
    journal.error(`[envoi-lead] courriel envoyé au lead ${leadId} mais non journalisé :`, (e as Error).message);
  }
  revalidatePath(`/conversations/${leadId}`);
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

/** Raison qui empêche de planifier (null = permis) — code PUR, testé. */
export function refusPlanification(p: { canal: CanalEnvoi; texte: string; objet?: string | null; quand: Date }, maintenant = new Date()): string | null {
  if (!p.texte.trim()) return "Message vide.";
  if (p.canal === "COURRIEL" && !p.objet?.trim()) return "Objet requis.";
  if (contientUnPrix(`${p.objet ?? ""} ${p.texte}`)) return REFUS_PRIX;
  if (Number.isNaN(p.quand.getTime())) return "Date d'envoi invalide (AAAA-MM-JJTHH:MM, heure de Québec).";
  if (p.quand.getTime() < maintenant.getTime() + 60_000) return "La date d'envoi doit être dans le futur.";
  if (p.quand.getTime() > maintenant.getTime() + SIX_MOIS_MS) return "Au plus 6 mois d'avance.";
  if (p.canal === "SMS") {
    const h = heureQuebec(p.quand);
    if (h < 8 || h >= 20) return "Texto : entre 8 h et 20 h (heure de Québec) seulement.";
  }
  return null;
}

/** Planifie un texto ou un courriel au lead ; renvoie l'id du job (annulable). */
export async function planifierEnvoiLead(user: AuditUser, p: { canal: CanalEnvoi; leadId: string; objet?: string | null; texte: string; quand: Date }): Promise<ResEnvoi & { quand?: string }> {
  const refus = refusPlanification(p);
  if (refus) return { ok: false, error: refus };
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: p.leadId }, include: { contacts: { where: { isPrimary: true }, take: 1 } } });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  if (p.canal === "SMS" && lead.optOut) return { ok: false, error: "Ce lead a demandé de ne plus recevoir de textos." };
  if (p.canal === "SMS" && !lead.chatGuid && !lead.phone) return { ok: false, error: "Lead sans téléphone ni conversation." };
  if (p.canal === "COURRIEL" && !lead.contacts[0]?.email) return { ok: false, error: "Aucune adresse email pour ce lead." };
  const payload: PayloadEnvoiPlanifie = { canal: p.canal, leadId: p.leadId, objet: p.objet?.trim() || null, texte: p.texte.trim(), par: user.name ?? null };
  const job = await db.scheduledJob.create({ data: { organizationId: await getOrgId(), type: TYPE_ENVOI_PLANIFIE, runAt: p.quand, status: "PENDING", payload: payload as unknown as Prisma.InputJsonValue } });
  await recordAudit({ entityType: "LEAD", entityId: p.leadId, action: "UPDATE", user, summary: `${p.canal === "SMS" ? "Texto" : "Courriel"} planifié pour le ${p.quand.toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "long", timeStyle: "short" })}` });
  revalidatePath(`/conversations/${p.leadId}`);
  revalidatePath(`/leads/${p.leadId}`);
  return { ok: true, id: job.id, quand: p.quand.toISOString() };
}

/** Annule un envoi planifié pas encore parti. */
export async function annulerEnvoiPlanifie(user: AuditUser, jobId: string): Promise<ResEnvoi> {
  const { db } = await prismaOrg();
  const job = await db.scheduledJob.findUnique({ where: { id: jobId } });
  if (!job || job.type !== TYPE_ENVOI_PLANIFIE) return { ok: false, error: "Envoi planifié introuvable." };
  if (job.status !== "PENDING") return { ok: false, error: "Cet envoi n'est plus en attente (déjà parti ou annulé)." };
  const r = await db.scheduledJob.updateMany({ where: { id: jobId, status: "PENDING" }, data: { status: "CANCELLED" } });
  if (!r.count) return { ok: false, error: "Cet envoi vient de partir." };
  const p = job.payload as unknown as PayloadEnvoiPlanifie;
  await recordAudit({ entityType: "LEAD", entityId: p.leadId, action: "UPDATE", user, summary: `${p.canal === "SMS" ? "Texto" : "Courriel"} planifié annulé` });
  revalidatePath(`/conversations/${p.leadId}`);
  revalidatePath(`/leads/${p.leadId}`);
  return { ok: true, id: jobId };
}

export interface EnvoiPlanifie { id: string; canal: CanalEnvoi; leadId: string; objet: string | null; texte: string; quand: string; par: string | null }

/** Envois planifiés en attente (d'un lead, ou tous). */
export async function envoisPlanifies(leadId?: string): Promise<EnvoiPlanifie[]> {
  const jobs = await (await prismaOrg()).db.scheduledJob.findMany({
    where: { type: TYPE_ENVOI_PLANIFIE, status: "PENDING", ...(leadId ? { payload: { path: ["leadId"], equals: leadId } } : {}) },
    orderBy: { runAt: "asc" }, take: 100,
  });
  return jobs.map((j) => { const p = j.payload as unknown as PayloadEnvoiPlanifie; return { id: j.id, canal: p.canal, leadId: p.leadId, objet: p.objet ?? null, texte: p.texte, quand: j.runAt.toISOString(), par: p.par ?? null }; });
}

/** Plage où aucun texto planifié ne part (20 h à 8 h, heure de Québec) : la même que refusPlanification. */
const SILENCE_TEXTO = "20-08";

/**
 * Job ENVOI_PLANIFIE : revérifie les règles puis envoie. Échec d'envoi = exception (réessais du répartiteur).
 * L2A-10 : un réessai (2, 4, 8, 16 min plus tard) peut tomber après 20 h → texto reporté à 8 h (« reporte »).
 */
export async function traiterEnvoiPlanifie(job: { id: string; payload: unknown }, maintenant: Date = new Date()): Promise<"reporte" | void> {
  const p = job.payload as PayloadEnvoiPlanifie;
  if (contientUnPrix(`${p.objet ?? ""} ${p.texte}`)) { journal.warn(`[envoi-planifie] ${job.id} abandonné : prix dans le message`); return; }
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: p.leadId }, select: { id: true, optOut: true } });
  if (!lead) { journal.warn(`[envoi-planifie] ${job.id} abandonné : lead supprimé`); return; }
  if (p.canal === "SMS") {
    if (lead.optOut) { journal.warn(`[envoi-planifie] ${job.id} abandonné : le lead a demandé l'arrêt des textos`); return; }
    if (dansHeuresSilence(maintenant, SILENCE_TEXTO)) {
      const runAt = finHeuresSilence(maintenant, SILENCE_TEXTO);
      await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt } });
      journal.info(`[envoi-planifie] ${job.id} : texto reporté à ${runAt.toISOString()} (rien après 20 h)`);
      return "reporte";
    }
    const r = await envoyerTexteLead(p.leadId, p.texte, { automatique: true, source: "envoi planifié" });
    if (!r.ok) throw new Error(r.error ?? "texto non envoyé");
  } else {
    const r = await envoyerCourrielLead(p.leadId, p.objet ?? "", p.texte, { automatique: true, source: "envoi planifié" });
    if (!r.ok) throw new Error(r.error ?? "courriel non envoyé");
  }
}
