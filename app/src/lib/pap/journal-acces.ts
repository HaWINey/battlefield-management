/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, T2.11) — journal d'accès du porte-à-porte, par lib/audit.ts (AuditLog de
 * l'organisation) : clics « Voir au rôle », consultations de fiches de lead, exports. Ne jette jamais.
 * Le schéma n'a ni entité PORTE_A_PORTE ni action « lecture » : on inscrit une entrée CREATE (« un accès a eu lieu »)
 * sur l'entité la plus proche (LEAD pour une fiche de lead, ORGANISATION sinon), préfixée « [Accès PAP] ».
 */
import { recordAudit, type AuditUser } from "@/lib/audit";

export type AccesPap = "voir_role" | "fiche_lead" | "export";

const LIBELLES: Record<AccesPap, string> = {
  voir_role: "« Voir au rôle »",
  fiche_lead: "Consultation de la fiche du lead",
  export: "Export",
};

export async function journaliserAccesPap(user: AuditUser, type: AccesPap, ressourceId: string, detail = ""): Promise<void> {
  await recordAudit({
    entityType: type === "fiche_lead" ? "LEAD" : "ORGANISATION",
    entityId: ressourceId,
    action: "CREATE",
    user,
    summary: `[Accès PAP] ${LIBELLES[type]}${detail ? ` — ${detail.slice(0, 300)}` : ""}`,
  });
}
