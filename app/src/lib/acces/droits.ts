/**
 * Droits d'une entreprise (module 13 R6, T13.3) : surcharge de l'entreprise (OrganizationEntitlement), sinon plan
 * (Organization.planId → Plan). Cache de 60 s par organisation, vidé à chaque modification (invaliderDroits).
 *
 * hasFeature est vérifié CÔTÉ SERVEUR : action() (server/action.ts), layouts des pages (GardeFonction), routes d'API
 * (refusFonction), jobs (lib/jobs/executer.ts), outils MCP (lib/mcp/serveur.ts), IA (lib/llm.ts), stockage, envois.
 * Organisation opératrice (Exemple) : plan OPERATEUR (tout, aucune limite) ; si la base ne répond pas, l'opératrice
 * garde tout (aucun changement pour Exemple), les autres sont refusées (fermé par défaut).
 */
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import {
  MESSAGE_FONCTION_NON_INCLUSE,
  PLAN_OPERATEUR,
  resoudreDroits,
  type CleFonction,
  type ContenuPlan,
  type Droits,
} from "./fonctions";

export { MESSAGE_FONCTION_NON_INCLUSE };

/** Fonction non incluse dans l'accès de l'entreprise (→ 403). */
export class FonctionNonIncluse extends Error {
  readonly code = "FONCTION_NON_INCLUSE";
  readonly statut = 403;
  constructor(readonly cle: string) {
    super(MESSAGE_FONCTION_NON_INCLUSE);
    this.name = "FonctionNonIncluse";
  }
}

export const estFonctionNonIncluse = (e: unknown): e is FonctionNonIncluse =>
  (e as { code?: string } | null)?.code === "FONCTION_NON_INCLUSE";

const TTL_MS = 60_000;
const cache = new Map<string, { a: number; v: Droits }>();

/** Vide le cache (une organisation, ou toutes — modification d'un plan). */
export function invaliderDroits(orgId?: string): void {
  if (orgId) cache.delete(orgId);
  else cache.clear();
}

function contenuPlan(p: { code: string; features: unknown; limites: unknown; illimite: boolean }): ContenuPlan & { code: string } {
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, never>) : {});
  return { code: p.code, features: obj(p.features), limites: obj(p.limites), illimite: p.illimite };
}

async function chargerDroits(orgId: string): Promise<Droits> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { estOperateur: true, plan: { select: { code: true, features: true, limites: true, illimite: true } } },
  });
  if (!org) throw new FonctionNonIncluse("organisation");
  const surcharges = await prismaPourOrg(prisma, orgId).organizationEntitlement.findMany({ select: { cle: true, valeur: true, motif: true } });
  return resoudreDroits({ plan: org.plan ? contenuPlan(org.plan) : null, estOperateur: org.estOperateur, surcharges });
}

/** Droits résolus de l'organisation (cache 60 s). */
export async function droitsDe(orgId: string): Promise<Droits> {
  const c = cache.get(orgId);
  if (c && Date.now() - c.a < TTL_MS) return c.v;
  try {
    const v = await chargerDroits(orgId);
    cache.set(orgId, { a: Date.now(), v });
    return v;
  } catch (e) {
    if (orgId === ORG_OPERATEUR_ID && !estFonctionNonIncluse(e)) {
      journal.warn("[acces] droits de l'opératrice illisibles : tout permis (plan OPERATEUR)", e);
      return resoudreDroits({ plan: { ...PLAN_OPERATEUR, code: "OPERATEUR" }, estOperateur: true, surcharges: [] });
    }
    throw e;
  }
}

export async function hasFeature(orgId: string, cle: CleFonction): Promise<boolean> {
  return (await droitsDe(orgId)).features[cle] === true;
}

/** Lève FonctionNonIncluse si une des fonctions manque. */
export async function exigerFonction(orgId: string, ...cles: CleFonction[]): Promise<void> {
  const d = await droitsDe(orgId);
  for (const c of cles) if (!d.features[c]) throw new FonctionNonIncluse(c);
}

/** Organisation active (session, job, avecOrganisation) : exige la fonction. Pour les actions sans action(). */
export async function exigerFonctionActive(...cles: CleFonction[]): Promise<void> {
  const { getOrgId } = await import("@/lib/organisation/contexte");
  await exigerFonction(await getOrgId(), ...cles);
}

/** Corps de la réponse 403 des routes d'API. */
export function reponseFonctionNonIncluse(cle: string): Response {
  return new Response(JSON.stringify({ error: MESSAGE_FONCTION_NON_INCLUSE, fonction: cle }), {
    status: 403,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
