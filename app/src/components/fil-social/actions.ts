"use server";
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { basculerBot, repondreSocial } from "@/lib/chatbot/fil-social";

/** Coupe ou remet le bot ChatbotX dans une conversation Messenger/Instagram (clic sur la fiche lead/client). */
export const basculerBotConversation = action(
  { nom: "chatbot.basculerBot", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] },
  () => async (_user, conversationId: string, actif: boolean, chemin: string) => {
    try {
      await basculerBot(conversationId, actif);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    if (chemin.startsWith("/")) revalidatePath(chemin);
    return { ok: true };
  },
);

/** Réponse de l'équipe dans le canal choisi (Messenger ou Instagram), depuis la fiche. */
export const repondreConversationSociale = action(
  { nom: "chatbot.repondre", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] },
  () => async (_user, conversationId: string, inboxId: string, texte: string, chemin: string) => {
    let r: Awaited<ReturnType<typeof repondreSocial>>;
    try {
      r = await repondreSocial(conversationId, inboxId, texte);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    if (r.ok && chemin.startsWith("/")) revalidatePath(chemin);
    return r;
  },
);
