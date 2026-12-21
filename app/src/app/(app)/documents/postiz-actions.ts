"use server";

import { action, type ResultatAction } from "@/server/action";
import { documentVersPostiz } from "@/lib/postiz/fichiers";
import { journal } from "@/lib/journal";

/** Envoie une photo ou une vidéo du CRM dans la bibliothèque de médias de Postiz (page Publier). */
export const envoyerAPostiz = action(
  { nom: "documents.envoyerAPostiz", roles: ["ADMIN", "OFFICE"] },
  () => async (user, documentId: string): Promise<ResultatAction & { deja?: boolean; path?: string }> => {
    try {
      const m = await documentVersPostiz(documentId);
      journal.info(`[postiz] fichier ${documentId} → média ${m.id} (${m.deja ? "déjà envoyé" : "envoyé"}) par ${user.id}`);
      return { ok: true, deja: m.deja, path: m.path };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      journal.warn(`[postiz] envoi du fichier ${documentId} refusé : ${msg}`);
      return { ok: false, error: msg.startsWith("Postiz") ? "Postiz ne répond pas — réessayez." : msg };
    }
  },
);
