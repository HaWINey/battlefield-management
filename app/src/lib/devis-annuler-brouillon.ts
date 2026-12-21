/**
 * Annule (archive) une soumission BROUILLON jamais envoyée — doublons créés par des corrections successives.
 * Contrairement à REFUSE / EXPIRE par devis.setQuoteStatus, NE TOUCHE NI à l'étape du lead, NI à ses relances,
 * NI à la fiche Soumission : le devis passe EXPIRE avec brouillonAnnuleLe (exclu des statistiques), l'estimation
 * d'origine est détachée (elle peut générer une nouvelle soumission). Module sans "use server" : l'appelant vérifie le rôle.
 */
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit, type AuditUser } from "@/lib/audit";

/** Raison du refus (null = permis) — code PUR, testé. */
export function refusAnnulation(q: { status: string; signedAt: Date | null; brouillonAnnuleLe: Date | null }): string | null {
  if (q.brouillonAnnuleLe) return "Ce brouillon est déjà annulé.";
  if (q.signedAt) return "Soumission signée : elle ne s'annule pas.";
  if (q.status !== "BROUILLON") return "Seul un BROUILLON jamais envoyé s'annule ici (pour une soumission envoyée : statut REFUSE ou EXPIRE).";
  return null;
}

export async function annulerBrouillonDevis(user: AuditUser, quoteId: string): Promise<{ ok: boolean; error?: string; numero?: string }> {
  const { db } = await prismaOrg();
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { id: true, numero: true, status: true, signedAt: true, brouillonAnnuleLe: true, leadId: true } });
  if (!q) return { ok: false, error: "Soumission introuvable." };
  const refus = refusAnnulation(q);
  if (refus) return { ok: false, error: refus };
  await db.quote.update({ where: { id: quoteId }, data: { status: "EXPIRE", brouillonAnnuleLe: new Date() } });
  await db.estimate.updateMany({ where: { quoteId }, data: { quoteId: null } });
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `Brouillon ${q.numero} annulé (jamais envoyé ; lead et relances inchangés)` });
  revalidatePath("/devis");
  revalidatePath(`/devis/${quoteId}`);
  if (q.leadId) revalidatePath(`/leads/${q.leadId}`);
  return { ok: true, numero: q.numero };
}
