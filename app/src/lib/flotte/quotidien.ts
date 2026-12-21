/**
 * Tâche périodique du module Camions et santé-sécurité (job FLOTTE, une fois par heure et par organisation) :
 * - entretiens dus → une tâche (Todo) par échéance, jamais en double (entretien-du.ts) ;
 * - rappel de la vérification hebdomadaire au conducteur habituel au jour et à l'heure réglés (rappel-inspection.ts).
 */
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { isEnabled } from "@/lib/organisation/modules";
import { jourQuebec } from "@/lib/projects/calendrier";
import { jourHeureQuebec } from "./dates";

export const TYPE_JOB_FLOTTE = "FLOTTE";

export async function planifierFlotte(maintenant = new Date()): Promise<boolean> {
  const { db, orgId } = await prismaOrg();
  if (!(await isEnabled(orgId, "fleet"))) return false;
  const key = `flotte:${jourQuebec(maintenant)}:${jourHeureQuebec(maintenant).heure}`;
  if (await db.scheduledJob.findFirst({ where: { type: TYPE_JOB_FLOTTE, payload: { path: ["key"], equals: key } }, select: { id: true } })) return false;
  await db.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB_FLOTTE, runAt: maintenant, status: "PENDING", payload: { key } as Prisma.InputJsonValue } });
  return true;
}

export async function traiterFlotte(_job: { payload: unknown }, maintenant = new Date()): Promise<{ entretiens: number; rappels: number }> {
  const { verifierEntretiensDus } = await import("./entretien-du");
  const { rappelerInspections } = await import("./rappel-inspection");
  const entretiens = await verifierEntretiensDus(maintenant);
  const rappels = await rappelerInspections(maintenant);
  return { entretiens, rappels };
}
