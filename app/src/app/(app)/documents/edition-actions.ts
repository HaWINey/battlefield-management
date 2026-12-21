"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import { ErreurEdition, creerFichier, enregistrerDocument, type Genre } from "@/lib/fichiers/edition";

/** Crée un document texte ou un tableau vide à l'emplacement courant du navigateur. */
export const creerDocumentVide = action({ nom: "documents.edition.creerDocumentVide", roles: "connecte" }, () => async (user, emplacement: string, genre: Genre, nom: string): Promise<{ ok: boolean; id?: string; error?: string }> => {
  try {
    const doc = await creerFichier(user, String(emplacement), genre === "tableau" ? "tableau" : "texte", String(nom ?? ""));
    revalidatePath("/documents");
    return { ok: true, id: doc.id };
  } catch (e) {
    if (e instanceof ErreurEdition) return { ok: false, error: e.message };
    throw e;
  }
});

/** Sauvegarde automatique de l'éditeur. */
export const sauverDocument = action({ nom: "documents.edition.sauverDocument", roles: "connecte" }, () => async (user, id: string, contenu: string, version: string): Promise<{ ok: boolean; version?: string; error?: string; conflit?: boolean }> => {
  try {
    return { ok: true, version: await enregistrerDocument(user, String(id), contenu, String(version)) };
  } catch (e) {
    if (e instanceof ErreurEdition) return { ok: false, error: e.message, conflit: e.code === "conflit" };
    throw e;
  }
});
