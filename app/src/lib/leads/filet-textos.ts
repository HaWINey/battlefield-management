import { Prisma } from "@prisma/client";
import { journal } from "@/lib/journal";
import { sqlOrg } from "@/lib/prisma";
import { DELAI_FILET_MS } from "@/lib/orchestrator";

// Leads clos / désabonnés : jamais repris (même liste que NO_FETCH de /api/worker/poll).
const NO_FETCH = ["OPT_OUT", "GAGNE", "PERDU"];

// Filet (L2B-42) : leads dont le DERNIER message est entrant, vieux d'au moins 2 min (délai du filet) et de moins de
// 7 jours. Une seule requête (DISTINCT ON) au lieu de 50 leads au hasard + un findFirst par lead (~115 000 requêtes / jour).
const FILET_FENETRE_JOURS = 7;
const FILET_GARDE = 200;

export interface CandidatFilet { id: string; engagementStatus: string; qualificationData: unknown; direction: string; createdAt: Date }

/** Leads à reprendre par le filet du poll (organisation donnée), les plus anciens d'abord. */
export async function candidatsFilet(orgId: string, maintenant = new Date()): Promise<CandidatFilet[]> {
  const depuis = new Date(maintenant.getTime() - FILET_FENETRE_JOURS * 24 * 3600_000);
  const avant = new Date(maintenant.getTime() - DELAI_FILET_MS);
  const lignes = await sqlOrg(orgId).$queryRaw<CandidatFilet[]>(Prisma.sql`
    SELECT l.id, l."engagementStatus", l."qualificationData", d.direction, d."createdAt"
    FROM (
      SELECT DISTINCT ON (m."leadId") m."leadId", m.direction, m."createdAt"
      FROM "LeadMessage" m
      WHERE m."organizationId" = ${orgId} AND m."createdAt" > ${depuis}
      ORDER BY m."leadId", m."createdAt" DESC
    ) d
    JOIN "Lead" l ON l.id = d."leadId" AND l."organizationId" = ${orgId}
    WHERE d.direction = 'INBOUND'
      AND d."createdAt" <= ${avant}
      AND l."chatGuid" IS NOT NULL
      AND l."optOut" = false
      AND l."engagementStatus" NOT IN (${Prisma.join(NO_FETCH)})
    ORDER BY d."createdAt" ASC
    LIMIT ${FILET_GARDE + 1}`);
  if (lignes.length > FILET_GARDE) {
    journal.warn(`[worker] filet des textos : plus de ${FILET_GARDE} leads à reprendre, les plus anciens d'abord, la suite au prochain passage.`);
    return lignes.slice(0, FILET_GARDE);
  }
  return lignes;
}
