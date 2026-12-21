/**
 * Plan 22 — entrée d'audit pour un événement SANS utilisateur du CRM (signature du client sur la page publique,
 * fin de projet traitée par le système). `recordAudit` exige un compte ; ici userId reste vide. Ne lève jamais.
 */
import type { AuditEntity } from "@prisma/client";
import { journal } from "@/lib/journal";
import { prismaOrg } from "@/lib/organisation/db";

export async function auditSansCompte(entityType: AuditEntity, entityId: string, qui: string, summary: string): Promise<void> {
  try {
    const { db, orgId } = await prismaOrg();
    await db.auditLog.create({ data: { organizationId: orgId, entityType, entityId, action: "UPDATE", userId: null, userName: qui.slice(0, 120), summary: summary.slice(0, 500) } });
  } catch (e) {
    journal.error("[contrat] audit", e);
  }
}
