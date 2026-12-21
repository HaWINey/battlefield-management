/**
 * Module 16 (R9) — suivi du dépôt. Le montant vient de la soumission signée (lib/projects/start.ts). Reçu quand les
 * paiements du client liés au projet ou à la soumission atteignent ce montant, ou quand l'équipe le marque reçu
 * (virement Interac encaissé sans facture). Pas reçu à la date limite : rappel INTERNE (le rappel au client passe
 * par l'approbation).
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { argent } from "./courriel-confirmation";

export const REF_TODO_DEPOT = "todo:depot";

async function marquer(projectId: string, quand: Date, source: string): Promise<boolean> {
  const { db, orgId } = await prismaOrg();
  const n = await db.projectStart.updateMany({ where: { projectId, acompteRecuLe: null }, data: { acompteRecuLe: quand } });
  if (!n.count) return false;
  await db.todo.updateMany({ where: { projectId, sourceRef: REF_TODO_DEPOT, statut: { not: "FAIT" } }, data: { statut: "FAIT" } });
  const ps = await db.projectStart.findUnique({ where: { projectId }, select: { acompteMontant: true, project: { select: { name: true } } } });
  const montant = ps?.acompteMontant != null ? ` de ${argent(Number(ps.acompteMontant))}` : "";
  await db.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `Dépôt${montant} reçu (${source}).`, projectId } });
  const { texterAdmin, lienCrm } = await import("@/lib/notify-admin");
  await texterAdmin(`💰 Dépôt${montant} reçu — ${ps?.project.name ?? "projet"}. ${lienCrm(`/projets/${projectId}`)}`, { cle: `depot-recu:${projectId}` }).catch((e) => journal.warn("[depot] avis", (e as Error).message));
  return true;
}

/** Marqué reçu à la main (interface ou MCP). */
export async function marquerDepotRecu(projectId: string, date?: Date): Promise<{ ok: boolean; error?: string }> {
  const { db } = await prismaOrg();
  const ps = await db.projectStart.findUnique({ where: { projectId }, select: { acompteRecuLe: true } });
  if (!ps) return { ok: false, error: "Plan du projet non généré." };
  if (ps.acompteRecuLe) return { ok: true };
  await marquer(projectId, date ?? new Date(), "marqué reçu");
  return { ok: true };
}

/**
 * À appeler après l'enregistrement d'un paiement REÇU sur une facture. Au mieux : ne lève jamais.
 * Total des paiements reçus sur les factures du projet (ou de la soumission) ≥ dépôt → dépôt reçu.
 */
export async function rapprocherDepot(invoiceId: string | null | undefined): Promise<void> {
  if (!invoiceId) return;
  try {
    const { db } = await prismaOrg();
    const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { projectId: true, quoteId: true } });
    if (!inv || (!inv.projectId && !inv.quoteId)) return;
    const ps = await db.projectStart.findFirst({
      where: { acompteRecuLe: null, acompteMontant: { not: null }, OR: [...(inv.projectId ? [{ projectId: inv.projectId }] : []), ...(inv.quoteId ? [{ quoteId: inv.quoteId }] : [])] },
      select: { projectId: true, quoteId: true, acompteMontant: true },
    });
    if (!ps?.acompteMontant) return;
    const recus = await db.payment.aggregate({ _sum: { montant: true }, where: { sens: "RECU", invoice: { OR: [{ projectId: ps.projectId }, { quoteId: ps.quoteId }] } } });
    const total = recus._sum.montant ?? new Prisma.Decimal(0);
    if (total.greaterThanOrEqualTo(ps.acompteMontant)) await marquer(ps.projectId, new Date(), "paiement enregistré");
  } catch (e) {
    journal.error("[depot] rapprochement", e);
  }
}

/** Job DEPOT_RAPPEL (planifié à la génération, lendemain de la date limite) : rappel interne si rien n'est reçu. */
export async function traiterRappelDepot(job: { payload: unknown }): Promise<void> {
  const projectId = String((job.payload as { projectId?: unknown })?.projectId ?? "");
  const { db, orgId } = await prismaOrg();
  const ps = await db.projectStart.findUnique({ where: { projectId }, select: { acompteRecuLe: true, acompteMontant: true, project: { select: { name: true, responsableId: true, status: true } } } });
  if (!ps || ps.acompteRecuLe || ps.acompteMontant == null || ps.project.status === "ANNULE") return;
  const titre = `Dépôt de ${argent(Number(ps.acompteMontant))} non reçu — relancer le client`;
  if (!(await db.todo.findFirst({ where: { projectId, sourceRef: "todo:depot-relance" }, select: { id: true } }))) {
    await db.todo.create({ data: { organizationId: orgId, projectId, titre, description: "La date limite du dépôt est passée. Le rappel au client se demande depuis l'onglet Démarrage du projet (approbation).", priorite: "HAUTE", statut: "A_FAIRE", assignedToId: ps.project.responsableId, echeance: new Date(), origine: "AUTO_ESTIMATION", sourceRef: "todo:depot-relance" } });
  }
  const { texterAdmin, lienCrm } = await import("@/lib/notify-admin");
  await texterAdmin(`⏰ ${ps.project.name} : ${titre.toLowerCase()}. ${lienCrm(`/projets/${projectId}`)}`, { cle: `depot-retard:${projectId}` });
}

/** Même rapprochement, par numéro de facture (outils MCP de comptabilité). Au mieux. */
export async function rapprocherDepotParNumero(numero: string | null | undefined): Promise<void> {
  if (!numero) return;
  try {
    const { db } = await prismaOrg();
    const inv = await db.invoice.findFirst({ where: { numero }, select: { id: true } });
    await rapprocherDepot(inv?.id);
  } catch (e) {
    journal.error("[depot] rapprochement par numéro", e);
  }
}
