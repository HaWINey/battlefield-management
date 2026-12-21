import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "./contexte";
import { ORG_OPERATEUR_ID } from "./parametres";

/**
 * Plateforme (étape 7, lot 6 / T7.10). Ce qui appartient au SERVICE et non à une entreprise —
 * réglages techniques partagés (santé, alertes à l'admin, plafonds de clés d'API communes, génération
 * des jetons MCP), notifications à l'admin, transport des courriels — est rangé dans l'organisation
 * OPÉRATRICE, explicitement, par ces fonctions. Aucune donnée n'a bougé : tout l'existant est déjà
 * dans l'opératrice (backfill du lot 6). Pour Exemple, comportement identique.
 */
export const ORG_PLATEFORME_ID = ORG_OPERATEUR_ID;

/** Client Prisma de la plateforme (organisation opératrice), quel que soit le contexte de l'appelant. */
export function prismaPlateforme(): { db: PrismaClient; orgId: string } {
  return { db: prismaPourOrg(prisma, ORG_PLATEFORME_ID), orgId: ORG_PLATEFORME_ID };
}

/** Exécute fn dans l'organisation de la plateforme (notifications à l'admin, modules propres à Exemple). */
export function avecPlateforme<T>(fn: () => Promise<T>): Promise<T> {
  return avecOrganisation(ORG_PLATEFORME_ID, fn);
}
