/**
 * Étape 7 T7.8 (R3, R4 ; module 13 R2) — contrôle de Row Level Security AVANT chaque requete_sql.
 *
 * requete_sql pose app.org_id dans sa transaction et laisse les politiques org_isolation (migration
 * 20261116200000_rls_organisation) filtrer. Il REFUSE donc de s'exécuter (fail closed) si :
 *  - le rôle connecté contourne RLS (SUPERUSER ou BYPASSRLS) ;
 *  - une table à "organizationId" n'a pas RLS actif, est possédée par ce rôle (le propriétaire contourne RLS,
 *    hors FORCE), ou n'a pas exactement la politique org_isolation filtrée sur app.org_id ;
 *  - une vue ou vue matérialisée du schéma public lui est lisible sans security_invoker (elle lirait les tables
 *    avec les droits de son propriétaire, crm, donc sans RLS) ;
 *  - aucune table scopée n'est trouvée (schéma inattendu).
 * Un contrôle réussi est gardé 30 s (par connexion) ; un échec est recontrôlé à chaque appel.
 */
import { Prisma } from "@prisma/client";

export const POLITIQUE_RLS = "org_isolation";
export const CACHE_RLS_MS = 30_000;

export interface EtatRoleRls {
  role: string;
  superuser: boolean;
  bypassrls: boolean;
}
export interface EtatTableRls {
  table: string;
  rls: boolean;
  proprietaire: boolean;
  politiques: string[];
  filtres: (string | null)[];
}

/** Requête de contrôle, exécutée PAR LA CONNEXION de requete_sql (c'est son rôle qui compte). */
export const SQL_ROLE_RLS = Prisma.sql`
  SELECT rolname AS role, rolsuper AS superuser, rolbypassrls AS bypassrls FROM pg_roles WHERE rolname = current_user`;
export const SQL_TABLES_RLS = Prisma.sql`
  SELECT c.relname::text AS "table", c.relrowsecurity AS rls,
         pg_has_role(current_user, c.relowner, 'USAGE') AS proprietaire,
         COALESCE(array_agg(p.polname::text ORDER BY p.polname) FILTER (WHERE p.polname IS NOT NULL), '{}') AS politiques,
         COALESCE(array_agg(pg_get_expr(p.polqual, p.polrelid) ORDER BY p.polname) FILTER (WHERE p.polname IS NOT NULL), '{}') AS filtres
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organizationId' AND a.attnum > 0 AND NOT a.attisdropped
  LEFT JOIN pg_policy p ON p.polrelid = c.oid
  WHERE c.relkind IN ('r', 'p')
  GROUP BY c.relname, c.relrowsecurity, c.relowner
  ORDER BY 1`;
export const SQL_VUES_SANS_RLS = Prisma.sql`
  SELECT c.relname::text AS vue
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  WHERE c.relkind IN ('v', 'm') AND has_table_privilege(c.oid, 'SELECT')
    AND NOT (c.relkind = 'v' AND EXISTS (SELECT 1 FROM unnest(c.reloptions) o WHERE o ~* '^security_invoker=(true|on|yes|1)$'))
  ORDER BY 1`;

// Politique org_isolation : current_setting('app.org_id') (T7.8) ou public.org_courante() (qui le lit, et lève une erreur pour crm_app).
const FILTRE_ATTENDU = /current_setting\('app\.org_id'|org_courante\(\)/;

function liste(noms: string[]): string {
  return noms.length > 6 ? `${noms.slice(0, 6).join(", ")} et ${noms.length - 6} autre(s)` : noms.join(", ");
}

/** null = RLS en place pour ce rôle ; sinon le motif du refus (fonction pure, testée). */
export function evaluerRls(role: EtatRoleRls | undefined, tables: EtatTableRls[], vues: string[] = []): string | null {
  const refus = (motif: string) => `requete_sql refusé : ${motif}. Utiliser les outils list_*/get_*.`;
  if (!role) return refus("rôle Postgres de la connexion introuvable");
  if (role.superuser || role.bypassrls) return refus(`le rôle ${role.role} contourne Row Level Security (${role.superuser ? "SUPERUSER" : "BYPASSRLS"})`);
  if (!tables.length) return refus("aucune table à organizationId trouvée (schéma inattendu)");
  const sansRls = tables.filter((t) => !t.rls).map((t) => t.table);
  if (sansRls.length) return refus(`Row Level Security inactif sur ${liste(sansRls)} (migration 20261116200000_rls_organisation)`);
  const possedees = tables.filter((t) => t.proprietaire).map((t) => t.table);
  if (possedees.length) return refus(`le rôle ${role.role} est propriétaire de ${liste(possedees)} (le propriétaire contourne Row Level Security)`);
  const malFiltrees = tables
    .filter((t) => t.politiques.length !== 1 || t.politiques[0] !== POLITIQUE_RLS || !FILTRE_ATTENDU.test(t.filtres[0] ?? ""))
    .map((t) => t.table);
  if (malFiltrees.length) return refus(`politique ${POLITIQUE_RLS} absente ou modifiée sur ${liste(malFiltrees)}`);
  if (vues.length) return refus(`vue(s) lisible(s) sans security_invoker (contournent Row Level Security) : ${liste(vues)}`);
  return null;
}

type Tx = { $queryRaw<T = unknown>(q: Prisma.Sql): Prisma.PrismaPromise<T> };

let verifieA = 0;
/** Oublie le dernier contrôle réussi (tests, ou après une migration). */
export function oublierVerificationRls(): void {
  verifieA = 0;
}

/** Contrôle dans la transaction de requete_sql (cache 30 s des réussites). null = OK. */
export async function verifierRlsActif(tx: Tx, maintenant = Date.now()): Promise<string | null> {
  if (verifieA && maintenant - verifieA < CACHE_RLS_MS) return null;
  const [role] = await tx.$queryRaw<EtatRoleRls[]>(SQL_ROLE_RLS);
  const tables = await tx.$queryRaw<EtatTableRls[]>(SQL_TABLES_RLS);
  const vues = (await tx.$queryRaw<{ vue: string }[]>(SQL_VUES_SANS_RLS)).map((v) => v.vue);
  const refus = evaluerRls(role, tables, vues);
  verifieA = refus ? 0 : maintenant;
  return refus;
}
