-- Retour de la migration 20261116220000_rls_erreur_sans_org (politiques RLS d'avant : current_setting, 0 ligne sans app.org_id).
-- À passer APRÈS avoir retiré DATABASE_URL_APP de .env (l'app repasse en crm) et AVANT de remettre une image d'avant.
BEGIN;
CREATE OR REPLACE FUNCTION public.rls_appliquer_organisation()
RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  t record;
  n integer := 0;
BEGIN
  FOR t IN SELECT "table" FROM public.rls_tables_attendues() LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t."table");
    EXECUTE format('DROP POLICY IF EXISTS org_isolation ON public.%I', t."table");
    EXECUTE format(
      'CREATE POLICY org_isolation ON public.%I AS PERMISSIVE FOR ALL '
      'USING ("organizationId" = current_setting(''app.org_id'', true)) '
      'WITH CHECK ("organizationId" = current_setting(''app.org_id'', true))',
      t."table");
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.rls_appliquer_organisation() FROM PUBLIC;
SELECT public.rls_appliquer_organisation();
DROP FUNCTION IF EXISTS public.org_courante();
DELETE FROM _prisma_migrations WHERE migration_name = '20261116220000_rls_erreur_sans_org';
COMMIT;
