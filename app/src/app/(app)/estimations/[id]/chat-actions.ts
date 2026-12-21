"use server";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { annulerDernierTour, effacerChat, lireChat, tourDeChat, type MessageChat } from "@/lib/estimate/chat";
import { messageErreurIa } from "@/lib/llm";
import { recordAudit } from "@/lib/audit";
import { journal } from "@/lib/journal";

/** Envoie un message au chat de l'estimation : Claude modifie l'estimation par ses outils puis répond. */
export const discuterEstimation = action(
  { nom: "estimations.chat", roles: ["ADMIN", "OFFICE"] },
  () => async (user, id: string, message: string, images: string[] = []): Promise<ResultatAction & { messages?: MessageChat[]; actions?: string[] }> => {
    const jointes = Array.isArray(images) ? images.filter((x): x is string => typeof x === "string").slice(0, 4) : [];
    const texte = message.trim().slice(0, 8000) || (jointes.length ? "Voici des images de référence pour cette soumission." : "");
    if (!texte) return { ok: false, error: "Message vide" };
    try {
      const r = await tourDeChat(id, texte, jointes);
      if (r.actions.length) {
        await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Estimation (chat Claude) : ${r.actions.join(" ; ").slice(0, 900)}` });
      }
      revalidatePath(`/estimations/${id}`);
      return { ok: true, id, messages: r.messages, actions: r.actions };
    } catch (e) {
      journal.warn(`[estimation-chat] ${id} : ${e instanceof Error ? e.message : String(e)}`);
      return { ok: false, error: messageErreurIa(e, "le chat de l'estimation") };
    }
  },
);

export const chargerChatEstimation = action(
  { nom: "estimations.chatLire", roles: ["ADMIN", "OFFICE"] },
  () => async (_u, id: string): Promise<ResultatAction & { messages?: MessageChat[] }> => ({ ok: true, messages: await lireChat(id) }),
);

export const effacerChatEstimation = action(
  { nom: "estimations.chatEffacer", roles: ["ADMIN", "OFFICE"] },
  () => async (_u, id: string): Promise<ResultatAction> => {
    await effacerChat(id);
    return { ok: true };
  },
);

/** Annule le dernier tour de Claude qui a modifié l'estimation (retour à l'état d'avant). */
export const annulerTourChat = action(
  { nom: "estimations.chatAnnuler", roles: ["ADMIN", "OFFICE"] },
  () => async (user, id: string): Promise<ResultatAction & { messages?: MessageChat[] }> => {
    const r = await annulerDernierTour(id);
    if (!r.ok) return { ok: false, error: r.error };
    await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: "Estimation (chat Claude) : derniers changements de Claude annulés" });
    revalidatePath(`/estimations/${id}`);
    return { ok: true, id, messages: r.messages };
  },
);
