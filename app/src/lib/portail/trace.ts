/**
 * Toute action d'un compte SOUS_TRAITANT laisse une trace dans AuditLog
 * (entité PORTAIL_SOUS_TRAITANT, identifiant = le sous-traitant, nom du compte copié).
 * Consultations (fichier ouvert, projet consulté) : action UPDATE, résumé « Portail : … ».
 */
import type { AuditAction } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { journal } from "@/lib/journal";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { avecOrganisation } from "@/lib/organisation/contexte";
import type { ComptePortail } from "./db";

export async function tracerPortail(compte: ComptePortail, resume: string, action: AuditAction = "CREATE"): Promise<void> {
  // Audit M3 : journal dans l'organisation du SOUS-TRAITANT (fiche du compte), jamais l'organisation active à l'aveugle.
  const orgId = compte.sous_traitant_id ? await orgDeLigne("SousTraitant", "id", compte.sous_traitant_id) : null;
  if (!orgId) return void journal.warn("[portail] trace sans organisation (compte sans fiche de sous-traitant)", { compte: compte.id });
  await avecOrganisation(orgId, () => recordAudit({
    entityType: "PORTAIL_SOUS_TRAITANT",
    entityId: compte.sous_traitant_id ?? compte.id,
    action,
    user: { id: compte.id, name: compte.nom, email: compte.courriel },
    summary: `Portail : ${resume}`.slice(0, 500),
  }));
}
