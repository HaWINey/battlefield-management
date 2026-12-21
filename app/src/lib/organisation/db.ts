import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "./contexte";

/**
 * Client Prisma de l'organisation active (étape 7) : prismaPourOrg(prisma, await getOrgId()).
 * orgId sert aux créations (les types Prisma exigent organizationId) et aux clés uniques composites
 * (organizationId_code…). Module à part : contexte.ts n'importe pas lib/prisma (pas de cycle).
 */
export async function prismaOrg(): Promise<{ db: PrismaClient; orgId: string }> {
  const orgId = await getOrgId();
  return { db: prismaPourOrg(prisma, orgId), orgId };
}
