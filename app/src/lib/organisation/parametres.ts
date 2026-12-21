import { prisma } from "@/lib/prisma";
import { identiteDepuis, type Identite } from "./identite";

/**
 * Lecture des paramètres de l'entreprise (cache 60 s par organisation, vidé à l'enregistrement).
 */
export const ORG_OPERATEUR_ID = "org_principale";

const TTL_MS = 60_000;
const cache = new Map<string, { a: number; v: Identite }>();

/**
 * Identité d'une organisation ; sans argument : celle de l'organisation ACTIVE (getOrgId : session, ligne d'une
 * entrée publique, job) — T7.11 : avant, l'opératrice, donc le nom de Exemple sur les pages d'une autre organisation.
 * Sans session ni organisation imposée : l'opératrice, comme avant. Import dynamique (contexte.ts importe ce module).
 */
export async function getIdentite(org?: string): Promise<Identite> {
  const organizationId = org ?? (await (await import("./contexte")).getOrgId());
  const c = cache.get(organizationId);
  if (c && Date.now() - c.a < TTL_MS) return c.v;
  const [s, kit] = await Promise.all([
    prisma.organizationSettings.findUnique({ where: { organizationId } }),
    // Module 13 §7 : image de marque (absente : couleur des paramètres, aucun logo).
    prisma.brandKit.findUnique({ where: { organizationId } }),
  ]);
  if (!s) throw new Error(`Paramètres de l'entreprise introuvables (${organizationId}) : Paramètres → Entreprise.`);
  const v = identiteDepuis(s, kit, organizationId === ORG_OPERATEUR_ID, organizationId);
  cache.set(organizationId, { a: Date.now(), v });
  return v;
}

export function viderCacheIdentite(organizationId?: string): void {
  if (organizationId) cache.delete(organizationId);
  else cache.clear();
}
