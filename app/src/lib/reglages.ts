import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_PLATEFORME_ID } from "@/lib/organisation/plateforme";

/**
 * Réglages clé → valeur (AppSetting), étape 7 lot 6 : clé primaire (organizationId, key).
 *
 * Deux portées, toujours EXPLICITES à l'appel :
 *  - reglagesOrg()        → organisation active (getOrgId : session, organisation imposée, sinon opératrice) ;
 *  - reglagesPlateforme() → réglages du SERVICE, rangés dans l'organisation opératrice (CLES_PLATEFORME).
 * Inventaire et raisons : docs/plan/DECISIONS.md, « Lot 6 ».
 *
 * Accès direct (transaction, cas particulier) : (await prismaOrg()).db.appSetting avec
 * where: idReglage(orgId, key).
 */

/** Préfixes (ou clés exactes) des réglages de la PLATEFORME. Tout le reste est par organisation. */
export const CLES_PLATEFORME = [
  "sante:", // compteurs d'échecs consécutifs des tâches et intégrations (suivreSante, /api/health)
  "alerte-bug:", // dédoublonnage des alertes envoyées à l'admin (alerterBug)
  "carte:appels:", // plafond mensuel de la clé Google Static Maps commune (GOOGLE_PLACES_API_KEY)
  "trajets:appels:", // plafond mensuel des temps de route Google Routes (même clé commune), lib/deplacements/trajet.ts
  "mcp_oauth_generation", // génération des jetons OAuth du serveur MCP (révocation globale)
  "mcp_oauth_revoque_le", // date de la révocation globale : coupe aussi les clés de l'API publique créées avant (lib/mcp/oauth.ts)
  "stockage:recalcul:", // jour du dernier recalcul nocturne du stockage des entreprises (module 13 R9)
  "gmail:plateforme", // boîte Gmail de la PLATEFORME (invitations, courriels système), chiffrée (lib/courriel/boite.ts)
  "gmail:tokens", // boîte Gmail de l'OPÉRATRICE (info@ de Exemple) ; les autres organisations : « gmail:boite » chiffrée chez elles (lib/courriel/boite.ts)
] as const;

export const estClePlateforme = (key: string): boolean => CLES_PLATEFORME.some((p) => (p.endsWith(":") ? key.startsWith(p) : key === p));

export const idReglage = (organizationId: string, key: string) => ({ organizationId_key: { organizationId, key } });

export interface Reglages {
  readonly orgId: string;
  lire(key: string): Promise<string | null>;
  ecrire(key: string, value: string): Promise<void>;
  /** Crée la clé si elle n'existe pas ; true = créée, false = existait déjà (valeur gardée). */
  creerSiAbsent(key: string, value: string): Promise<boolean>;
  supprimer(...keys: string[]): Promise<void>;
  parPrefixe(prefixe: string): Promise<{ key: string; value: string }[]>;
  parCles(keys: string[]): Promise<{ key: string; value: string }[]>;
}

function verifierPortee(orgId: string, key: string): void {
  // Une clé de plateforme lue dans une autre organisation serait une copie vide et trompeuse : refus.
  if (orgId !== ORG_PLATEFORME_ID && estClePlateforme(key)) throw new Error(`Réglage de plateforme « ${key} » : utiliser reglagesPlateforme().`);
}

/** Réglages d'une organisation donnée. */
export function reglagesDe(orgId: string, client: PrismaClient = prisma): Reglages {
  const db = prismaPourOrg(client, orgId);
  return {
    orgId,
    async lire(key) {
      verifierPortee(orgId, key);
      return (await db.appSetting.findUnique({ where: idReglage(orgId, key) }))?.value ?? null;
    },
    async ecrire(key, value) {
      verifierPortee(orgId, key);
      await db.appSetting.upsert({ where: idReglage(orgId, key), create: { organizationId: orgId, key, value }, update: { value } });
    },
    async creerSiAbsent(key, value) {
      verifierPortee(orgId, key);
      const r = await db.appSetting.createMany({ data: [{ organizationId: orgId, key, value }], skipDuplicates: true });
      return r.count > 0;
    },
    async supprimer(...keys) {
      keys.forEach((k) => verifierPortee(orgId, k));
      if (keys.length) await db.appSetting.deleteMany({ where: { key: { in: keys } } });
    },
    async parPrefixe(prefixe) {
      verifierPortee(orgId, prefixe);
      return db.appSetting.findMany({ where: { key: { startsWith: prefixe } }, select: { key: true, value: true } });
    },
    async parCles(keys) {
      keys.forEach((k) => verifierPortee(orgId, k));
      if (!keys.length) return [];
      return db.appSetting.findMany({ where: { key: { in: keys } }, select: { key: true, value: true } });
    },
  };
}

/** Réglages de l'organisation active. */
export async function reglagesOrg(): Promise<Reglages> {
  return reglagesDe(await getOrgId());
}

/** Réglages de la plateforme (organisation opératrice), quel que soit le contexte de l'appelant. */
export function reglagesPlateforme(): Reglages {
  return reglagesDe(ORG_PLATEFORME_ID);
}
