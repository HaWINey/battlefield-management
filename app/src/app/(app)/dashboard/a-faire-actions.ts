"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import { modifierRetraits } from "@/lib/a-faire-retraits";

/**
 * Carte « À faire » : retirer (ou remettre) un élément calculé automatiquement.
 * Ne touche à AUCUNE donnée métier (lead, devis, rappel…) : seulement la liste des
 * éléments masqués de l'utilisateur connecté.
 */
const CLE = /^[a-z-]{2,20}:[a-z0-9]{6,40}:[0-9TZ:.\-]{0,30}(aucune)?$/i;

export const retirerAFaire = action({ nom: "dashboard.a-faire.retirerAFaire", roles: "connecte" }, () => async (user, cle: string): Promise<{ ok: boolean; error?: string }> => {
  if (!CLE.test(cle)) return { ok: false, error: "Élément inconnu." };
  await modifierRetraits(user.id, (r) => ({ ...r, [cle]: new Date().toISOString() }));
  revalidatePath("/dashboard");
  return { ok: true };
});

export const remettreAFaire = action({ nom: "dashboard.a-faire.remettreAFaire", roles: "connecte" }, () => async (user, cle: string): Promise<{ ok: boolean; error?: string }> => {
  if (!CLE.test(cle)) return { ok: false, error: "Élément inconnu." };
  await modifierRetraits(user.id, (r) => {
    const { [cle]: _retire, ...reste } = r;
    return reste;
  });
  revalidatePath("/dashboard");
  return { ok: true };
});
