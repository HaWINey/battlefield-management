"use server";

import { action } from "@/server/action";
import { chercherPartout, type ResultatRecherche } from "@/lib/recherche/globale";

/**
 * Recherche globale comme la palette ⌘K (L3-06) : nom, téléphone (chiffres), courriel, adresse, numéro SOU-/FAC-, sans
 * accents. Lecture seulement, dans l'entreprise active ; résultats filtrés par le rôle (lib/recherche/globale.ts).
 */
export const rechercheGlobale = action({ nom: "recherche.globale", roles: "connecte" }, () => async (user, q: string): Promise<{ ok: boolean; error?: string; resultats?: ResultatRecherche[] }> => {
  const texte = typeof q === "string" ? q.trim() : "";
  if (texte.length < 2) return { ok: false, error: "Tapez au moins 2 caractères." };
  return { ok: true, resultats: await chercherPartout(user, texte) };
});
