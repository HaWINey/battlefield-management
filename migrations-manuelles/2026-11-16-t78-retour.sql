-- Retour du ticket T7.8 de l'étape 7 (Row Level Security par organisation) : défait SEULEMENT la migration
-- 20261116200000_rls_organisation. À passer AVANT de remettre l'image d'avant T7.8 :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-t78-retour.sql
--
-- Pertes : AUCUNE (aucune donnée n'a été touchée par la migration ; seulement des politiques et deux fonctions).
-- L'image d'avant T7.8 ne pose pas app.org_id : sans ce retour, son requete_sql (rôle mcp_readonly) renverrait
-- 0 ligne sur toutes les tables scopées (le reste de l'app, rôle crm propriétaire, n'est pas touché par RLS).
-- Idempotent : relançable.
\set ON_ERROR_STOP 1
BEGIN;

DO $$
DECLARE t record;
BEGIN
  -- Toutes les tables qui portent la politique (même si la colonne organizationId a disparu depuis).
  FOR t IN
    SELECT DISTINCT c.relname
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND p.polname = 'org_isolation'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS org_isolation ON public.%I', t.relname);
  END LOOP;
  -- RLS désactivé sur toute table du schéma public qui l'a encore (aucune ne l'avait avant T7.8).
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND (c.relrowsecurity OR c.relforcerowsecurity)
  LOOP
    EXECUTE format('ALTER TABLE public.%I NO FORCE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS public.rls_appliquer_organisation();
DROP FUNCTION IF EXISTS public.rls_tables_attendues();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261116200000_rls_organisation';

-- Contrôle (doit afficher 0 | 0) :
SELECT (SELECT count(*) FROM pg_policy WHERE polname = 'org_isolation') AS politiques,
       (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relrowsecurity) AS tables_rls;

COMMIT;
