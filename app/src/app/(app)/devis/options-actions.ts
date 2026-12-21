"use server";

import { action } from "@/server/action";
import { configurerOptions, type RoleLigneSaisi } from "@/lib/soumissions/configurer";

/**
 * Plan 24 : rôles des options d'une soumission (BASE incluse, CHOIX une par groupe, AJOUT au choix avec « requiert »).
 * Logique dans lib/soumissions/configurer.ts. N'envoie rien.
 */
export const configurerOptionsDevis = action({ nom: "devis.optionsConfigurer", roles: ["ADMIN", "OFFICE"] }, () => async (user, quoteId: string, lignes: RoleLigneSaisi[]) => {
  return configurerOptions(user, quoteId, lignes);
});
