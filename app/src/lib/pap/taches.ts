/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §6, §7 règle 3, T2.15, T3.7) — tâches quotidiennes du porte-à-porte :
 *   PAP_PURGE            purges Loi 25 (lib/pap/purge.ts)
 *   PAP_COMMISSIONS_DUES CALCULEE → DUE quand le contrat est payé au complet (lib/pap/commissions.ts)
 * Planifiées UNE fois par jour et par organisation qui a la fonction porte_a_porte, par le worker (/api/worker/poll,
 * pourChaqueOrganisation) ; exécutées par le répartiteur unique (lib/jobs/executer.ts, HANDLERS) dans l'organisation du
 * job. Jour = heure de Québec, 3 h (heures creuses).
 */
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { hasFeature } from "@/lib/acces/droits";
import { jourQuebecA } from "@/lib/heures-silence";
import { CLE_TACHES_JOUR } from "./reglages";
import { cleJour } from "./stats";
import { purgerPap } from "./purge";
import { verifierCommissionsDues } from "./commissions";

export const TYPE_PURGE = "PAP_PURGE";
export const TYPE_COMMISSIONS_DUES = "PAP_COMMISSIONS_DUES";

/** Planifie les tâches du jour (idempotent : une fois par jour de Québec). Renvoie le nombre de jobs créés. */
export async function planifierTachesPap(orgId: string, maintenant = new Date()): Promise<number> {
  if (!(await hasFeature(orgId, "porte_a_porte"))) return 0;
  const r = reglagesDe(orgId);
  const jour = cleJour(maintenant);
  if ((await r.lire(CLE_TACHES_JOUR)) === jour) return 0;
  await r.ecrire(CLE_TACHES_JOUR, jour);
  const heure = jourQuebecA(maintenant, 0, 3);
  const runAt = heure.getTime() > maintenant.getTime() ? heure : maintenant;
  const db = prismaPourOrg(prisma, orgId);
  await db.scheduledJob.createMany({
    data: [TYPE_PURGE, TYPE_COMMISSIONS_DUES].map((type) => ({ organizationId: orgId, type, runAt, status: "PENDING", payload: { jour } })),
  });
  return 2;
}

/** Handler PAP_PURGE (organisation du job). */
export async function traiterPurgePap(): Promise<string> {
  const b = await purgerPap(await getOrgId());
  return `purge ${JSON.stringify(b)}`;
}

/** Handler PAP_COMMISSIONS_DUES (organisation du job). */
export async function traiterCommissionsDues(): Promise<string> {
  const n = await verifierCommissionsDues(await getOrgId());
  return `${n} commission(s) due(s)`;
}
