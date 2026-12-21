import type { PrismaClient } from "@prisma/client";
import { prismaDeLigne } from "@/lib/organisation/ligne";
import { prismaOrg } from "@/lib/organisation/db";

/**
 * Client Prisma de l'organisation d'UN sous-traitant (étape 7, lot 4) : c'est la fiche qui donne
 * l'organisation, avec ou sans session (page publique « Vos tarifs », désabonnement, réponses par
 * courriel, jobs de demande de prix et de l'IA des sous-traitants). Fiche inconnue : organisation
 * active (les lectures renvoient alors « introuvable », comme avant).
 */
export async function prismaDuSousTraitant(sousTraitantId: string): Promise<{ db: PrismaClient; orgId: string }> {
  return (await prismaDeLigne("SousTraitant", "id", sousTraitantId)) ?? (await prismaOrg());
}
