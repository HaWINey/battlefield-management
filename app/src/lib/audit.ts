import { journal } from "@/lib/journal";
import { prismaOrg } from "@/lib/organisation/db";
import type { AuditEntity, AuditAction } from "@prisma/client";

export interface AuditUser {
  id: string;
  name?: string | null;
  email?: string | null;
}

interface RecordAuditArgs {
  entityType: AuditEntity;
  entityId: string;
  action: AuditAction;
  user: AuditUser;
  summary: string;
  changes?: Record<string, { from: string; to: string }> | null;
}

/** Enregistre une entrée d'audit (qui a fait quoi, quand). Ne jette jamais. */
export async function recordAudit(args: RecordAuditArgs): Promise<void> {
  try {
    const { db, orgId } = await prismaOrg();
    // Session support (module 13 R16) : l'action est inscrite au nom de la personne RÉELLE de la plateforme.
    const { supportCourant, nomJournalSupport } = await import("@/lib/console/support-contexte");
    const support = await supportCourant();
    await db.auditLog.create({
      data: {
        organizationId: orgId,
        entityType: args.entityType,
        entityId: args.entityId,
        action: args.action,
        userId: support ? support.reelUid : args.user.id,
        userName: support ? nomJournalSupport(support) : (args.user.name ?? args.user.email ?? "—"),
        summary: args.summary,
        changes: args.changes ?? undefined,
      },
    });
  } catch (e) {
    journal.error("audit error", e);
  }
}

export interface FieldSpec {
  key: string;
  label: string;
  format?: (v: unknown) => string;
}

function defaultFormat(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object" && "toString" in v) return String(v);
  return String(v);
}

/**
 * Compare deux états sur une liste de champs et produit un résumé FR
 * (« Statut : Planifié → En cours · Budget : 1000 → 1500 »).
 */
export function computeDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  specs: FieldSpec[],
): { changes: Record<string, { from: string; to: string }> | null; summary: string } {
  const changes: Record<string, { from: string; to: string }> = {};
  const parts: string[] = [];
  for (const s of specs) {
    const fmt = s.format ?? defaultFormat;
    const from = fmt(before?.[s.key]);
    const to = fmt(after?.[s.key]);
    if (from !== to) {
      changes[s.key] = { from, to };
      parts.push(`${s.label} : ${from} → ${to}`);
    }
  }
  return {
    changes: Object.keys(changes).length ? changes : null,
    summary: parts.join(" · "),
  };
}
