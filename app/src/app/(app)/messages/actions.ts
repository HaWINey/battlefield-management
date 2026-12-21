"use server";
import { revalidatePath } from "next/cache";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { action } from "@/server/action";
import { marquerFilTraite } from "@/lib/messages/boite";
import { estCanalAutre } from "@/lib/messages/boite-logique";
import { marquerAutreTraite } from "@/lib/messages/traite-autres";

/**
 * L4-06 : « Traité » — le fil sort de la boîte « À répondre » sans réponse (ex. « ok merci ») jusqu'au prochain
 * message entrant. Rien n'est envoyé.
 * Passe 17 (L7-09) : `canal` = messenger / instagram / partenaires / sous-traitants → `id` est la conversation ChatbotX,
 * le partenaire ou le sous-traitant ; absent = `id` est un lead (comme avant).
 */
export const marquerTraite = action({ nom: "messages.marquerTraite", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (user, id: string, canal: string = "") => {
  await exigerFonctionActive("crm"); // module 13 R6 (comme les conversations)
  if (typeof id !== "string" || !id.trim()) return { ok: false, error: "Conversation manquante." };
  const c = typeof canal === "string" ? canal.trim().toLowerCase() : "";
  if (c && !estCanalAutre(c)) return { ok: false, error: "Canal inconnu." };
  const r = c && estCanalAutre(c) ? await marquerAutreTraite(c, id.trim(), user.id) : await marquerFilTraite(id.trim(), user.id);
  if (r.ok) revalidatePath("/messages");
  return r.ok ? { ok: true } : { ok: false, error: r.error };
});
