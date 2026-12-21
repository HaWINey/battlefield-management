"use server";
/**
 * « Donner des nouvelles au client » (parcours matériaux, lot 5) : courriel « votre soumission avance », sans prix,
 * signé « Exemple ». Logique dans lib/materiaux/nouvelles.ts.
 */
import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import { ErreurNouvelles, apercuNouvelles, envoyerNouvelles, type EntreeNouvelles } from "@/lib/materiaux/nouvelles";

const ROLES = ["ADMIN", "OFFICE"] as const;

const erreur = (e: unknown): { ok: false; error: string } => {
  if (e instanceof ErreurNouvelles) return { ok: false, error: e.message };
  throw e;
};

/** Aperçu exact (destinataire, sujet, HTML ; `planifie` si l'envoi partirait à 8 h). Rien n'est envoyé. */
export const apercuDonnerNouvelles = action({ nom: "leads.apercuNouvelles", roles: [...ROLES] }, () => async (_user, p: EntreeNouvelles): Promise<ResultatAction & { a?: string | null; refus?: string | null; sujet?: string; html?: string; planifie?: string | null; dernierEnvoi?: string | null }> => {
  try {
    return { ok: true, ...(await apercuNouvelles(p)) };
  } catch (e) {
    return erreur(e);
  }
});

/** Envoie le courriel (ou le planifie à 8 h s'il est passé 20 h). */
export const donnerNouvelles = action({ nom: "leads.donnerNouvelles", roles: [...ROLES] }, () => async (user, p: EntreeNouvelles): Promise<ResultatAction & { a?: string; planifie?: string | null }> => {
  try {
    const r = await envoyerNouvelles(p, user.name ?? user.email ?? null);
    await recordAudit({ entityType: p.leadId ? "LEAD" : "CLIENT", entityId: (p.leadId ?? p.clientId)!, action: "UPDATE", user, summary: `Nouvelles données au client (« votre soumission avance ») à ${r.a}${r.planifie ? `, planifié à ${r.planifie}` : ""}` });
    if (p.leadId) revalidatePath(`/leads/${p.leadId}`);
    if (p.clientId) revalidatePath(`/clients/${p.clientId}`);
    return { ok: true, ...r };
  } catch (e) {
    return erreur(e);
  }
});
