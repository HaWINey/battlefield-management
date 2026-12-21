"use server";

import { action } from "@/server/action";
import { sendQuoteCore, type SendQuoteResult } from "@/lib/send-quote-core";

/**
 * Envoie la soumission au client : courriel (lien de signature) + texto, en un clic.
 * Passe le devis à ENVOYE et démarre les suivis automatiques (lead).
 */
export const sendQuoteToClient = action({ nom: "send-quote.sendQuoteToClient", roles: ["ADMIN", "OFFICE"] }, () => async (user, quoteId: string, opts: { viaEmail?: boolean; viaSms?: boolean } = { viaEmail: true, viaSms: true }): Promise<SendQuoteResult> => {
  return sendQuoteCore(user, quoteId, opts);
});
