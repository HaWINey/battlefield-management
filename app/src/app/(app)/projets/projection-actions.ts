"use server";

/**
 * Coût projeté (lot 6) : seuil de l'alerte d'écart de marge, par organisation (points sous la marge prévue ; défaut 5).
 * Sans argument : lecture ; avec `points` : modification. Affichage seulement : l'alerte n'envoie rien.
 */
import { action } from "@/server/action";
import { ecrireSeuilEcart, lireSeuilEcart } from "@/lib/projects/projection-donnees";

export const seuilEcartMarge = action({ nom: "projets.seuilEcartMarge", roles: ["ADMIN", "OFFICE"] }, () => async (_user, points?: number | null) => {
  if (points == null) return { ok: true, seuilPoints: await lireSeuilEcart() };
  try {
    return { ok: true, seuilPoints: await ecrireSeuilEcart(Number(points)) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Seuil invalide." };
  }
});
