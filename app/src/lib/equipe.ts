import type { Prisma } from "@prisma/client";

/**
 * Comptes de L'ÉQUIPE de Exemple : tous sauf les comptes du portail des sous-traitants.
 * À utiliser partout où l'on liste des personnes (chat #général, assignations, partages, sélecteurs) :
 * un compte SOUS_TRAITANT n'est jamais un collègue.
 */
export const EQUIPE = { role: { not: "SOUS_TRAITANT" } } as const satisfies Prisma.UserWhereInput;
