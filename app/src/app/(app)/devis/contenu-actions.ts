"use server";

import { action } from "@/server/action";
import { lireContenuSoumission, modifierContenu, type SaisieContenu } from "@/lib/soumissions/contenu-service";
import { creerBloc, listerBlocs, modifierBloc } from "@/lib/soumissions/blocs-materiaux";

/**
 * Plan 25 : contenu du PDF de soumission détaillé (format « détaillé ») et bibliothèque des blocs Matériaux.
 * Logique dans lib/soumissions/contenu-service.ts et lib/soumissions/blocs-materiaux.ts. N'envoie rien.
 */
export const modifierContenuSoumission = action({ nom: "soumission.contenuModifier", roles: ["ADMIN", "OFFICE"] }, () => async (user, saisie: SaisieContenu) => {
  return modifierContenu(user, saisie ?? {});
});

export const lireContenuPdf = action({ nom: "soumission.contenuLire", roles: ["ADMIN", "OFFICE"] }, () => async (_user, cible: { estimationId?: string | null; quoteId?: string | null }) => {
  return lireContenuSoumission(cible ?? {});
});

export const listerBlocsMateriaux = action({ nom: "blocs_materiaux.lister", roles: ["ADMIN", "OFFICE"] }, () => async (_user, recherche: string | null = null) => {
  return { ok: true as const, blocs: await listerBlocs(recherche) };
});

export const creerBlocMateriaux = action({ nom: "blocs_materiaux.creer", roles: ["ADMIN", "OFFICE"] }, () => async (user, bloc: unknown) => {
  return creerBloc(user, bloc);
});

export const modifierBlocMateriaux = action({ nom: "blocs_materiaux.modifier", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, champs: unknown) => {
  return modifierBloc(user, id, champs);
});
