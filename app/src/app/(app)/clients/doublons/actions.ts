"use server";
/**
 * Doublons : fusion de clients et de leads, liaison d'un lead à son client. Entrées MCP : lib/mcp/pont/modules/doublons.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import { fusionnerClients, fusionnerLeads, relierLeadAuClient } from "@/lib/doublons/fusion";

const ROLES = ["ADMIN", "OFFICE"] as const;

/** Fusionne le client `absorberId` dans `garderId` (tout passe à la fiche gardée, l'autre disparaît). */
export const doublonsFusionnerClients = action({ nom: "doublons.fusionnerClients", roles: [...ROLES] }, () => async (user, garderId: string, absorberId: string) => {
  const r = await fusionnerClients(garderId, absorberId);
  if (r.ok) {
    await recordAudit({ entityType: "CLIENT", entityId: garderId, action: "UPDATE", user, summary: `Fusion : client ${absorberId} fusionné dans cette fiche (${r.deplaces} éléments déplacés)` });
    revalidatePath("/clients/doublons");
    revalidatePath(`/clients/${garderId}`);
  }
  return r;
});

/** Fusionne le lead `absorberId` dans `garderId` (messages, soumissions, tâches… ; relances de l'absorbé annulées). */
export const doublonsFusionnerLeads = action({ nom: "doublons.fusionnerLeads", roles: [...ROLES] }, () => async (user, garderId: string, absorberId: string) => {
  const r = await fusionnerLeads(garderId, absorberId);
  if (r.ok) {
    await recordAudit({ entityType: "LEAD", entityId: garderId, action: "UPDATE", user, summary: `Fusion : lead ${absorberId} fusionné dans cette fiche (${r.deplaces} éléments déplacés)` });
    revalidatePath("/clients/doublons");
    revalidatePath(`/leads/${garderId}`);
  }
  return r;
});

/** Relie un lead au client existant qui a le même téléphone ou courriel. */
export const doublonsRelierLead = action({ nom: "doublons.relierLead", roles: [...ROLES] }, () => async (_user, leadId: string, clientId: string) => {
  const r = await relierLeadAuClient(leadId, clientId);
  if (r.ok) revalidatePath("/clients/doublons");
  return r;
});
