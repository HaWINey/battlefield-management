/**
 * Exécution de l'outil MCP `requete_sql` (étape 7 T7.8 : R4 + module 13 R2).
 *
 * Dans UNE transaction de la connexion mcp_readonly : READ ONLY, 5 s, contrôle de Row Level Security
 * (lib/mcp/rls.ts, refus si absent ou contourné), puis app.org_id = organisation de l'appel ; les politiques
 * org_isolation ne laissent voir que ses lignes. La requête (déjà validée par verifierRequete) ne peut pas changer
 * app.org_id : set_config / current_setting / SET sont refusés par le filtre.
 */
import type { PrismaClient } from "@prisma/client";
import { MAX_LIGNES, nettoyerLignes } from "./sql-lecture";
import { verifierRlsActif } from "./rls";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

/**
 * Module 13 R2 : requete_sql (et le MCP) désactivé pour les organisations externes pendant la bêta. Il n'existe pas
 * encore de module `mcp` dans lib/organisation/modules.ts : l'organisation opératrice seule. Quand il existera :
 * remplacer par isEnabled(orgId, "mcp").
 */
export function requeteSqlPermise(orgId: string): boolean {
  return orgId === ORG_OPERATEUR_ID;
}

export const REFUS_ORGANISATION = "requete_sql n'est pas offert à cette entreprise pendant la bêta. Utiliser les outils list_*/get_*.";

class RefusRls extends Error {}

export type ResultatRequeteSql =
  | { nombre: number; tronque: boolean; colonnesMasquees?: string[]; lignes: Record<string, unknown>[] }
  | { error: string };

/** `sql` doit déjà avoir passé verifierRequete. */
export async function executerRequeteSql(lecture: PrismaClient, sql: string, orgId: string): Promise<ResultatRequeteSql> {
  if (!orgId) return { error: "requete_sql refusé : organisation inconnue." };
  try {
    const brut = await lecture.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '5s'");
      const refus = await verifierRlsActif(tx);
      if (refus) throw new RefusRls(refus);
      await tx.$queryRaw`SELECT set_config('app.org_id', ${orgId}, true)`;
      return tx.$queryRawUnsafe<Record<string, unknown>[]>(`select * from (${sql}) as requete limit ${MAX_LIGNES + 1}`);
    }, { timeout: 10_000, maxWait: 5_000 });
    const tronque = brut.length > MAX_LIGNES;
    const { lignes, colonnesMasquees } = nettoyerLignes(brut.slice(0, MAX_LIGNES));
    return { nombre: lignes.length, tronque, ...(colonnesMasquees.length ? { colonnesMasquees } : {}), lignes };
  } catch (e) {
    if (e instanceof RefusRls) return { error: e.message };
    return { error: (e as Error).message.split("\n").slice(-3).join(" ").slice(0, 600) };
  }
}
