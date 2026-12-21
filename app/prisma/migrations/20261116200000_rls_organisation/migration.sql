-- Étape 7 T7.8 (R3, R4 ; module 13 R2) — Row Level Security par organisation, DÉFENSE EN PROFONDEUR.
--
-- Chaque table du schéma public qui porte "organizationId" (énumération DYNAMIQUE au moment de la migration :
-- les tables du lot 6, migrées avant, sont incluses) reçoit :
--   ENABLE ROW LEVEL SECURITY (PAS « FORCE ») + politique org_isolation FOR ALL
--   USING / WITH CHECK ("organizationId" = current_setting('app.org_id', true)).
--
-- Qui est filtré : les rôles NON propriétaires sans BYPASSRLS, c.-à-d. mcp_readonly (outil MCP requete_sql, qui
-- pose app.org_id dans sa transaction). Sans app.org_id : 0 ligne.
-- Qui ne l'est PAS (voulu pour cette passe) : le rôle `crm` de l'application et des migrations (SUPERUSER et
-- propriétaire des tables : RLS est contourné) → AUCUN effet sur l'app ni sur les données. crm_portail ne lit que
-- les vues du schéma portail, qui appartiennent à crm (vues « security definer » de fait) → non filtrées, portail
-- inchangé (il filtre lui-même par portail.uid / portail.st).
--
-- Les politiques RLS et les fonctions ne font pas partie du schéma Prisma : migrate diff et le contrôle d'écart de
-- l'entrypoint ne les voient pas (vérifié : diff vide).
--
-- Nouvelle table scopée dans une migration future : terminer la migration par
--   SELECT public.rls_appliquer_organisation();
-- sinon requete_sql REFUSE de s'exécuter (contrôle lib/mcp/rls.ts, fail closed) jusqu'à ce que ce soit fait.
--
-- Idempotente (relançable). Retour : migrations-manuelles/2026-11-16-t78-retour.sql.

-- Contrôle : une ligne par table scopée, avec l'état de RLS et de la politique.
CREATE OR REPLACE FUNCTION public.rls_tables_attendues()
RETURNS TABLE ("table" text, rls_actif boolean, politique boolean)
LANGUAGE sql STABLE AS $$
  SELECT c.relname::text,
         c.relrowsecurity,
         EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'org_isolation')
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organizationId' AND a.attnum > 0 AND NOT a.attisdropped
  WHERE c.relkind IN ('r', 'p')
  ORDER BY 1
$$;

-- Application : active RLS et (re)crée la politique sur chaque table scopée. Renvoie le nombre de tables.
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

-- Seuls les propriétaires (crm) l'appellent ; personne d'autre ne pourrait de toute façon modifier les tables.
REVOKE ALL ON FUNCTION public.rls_appliquer_organisation() FROM PUBLIC;

DO $$
DECLARE
  n integer;
  manquantes text;
BEGIN
  n := public.rls_appliquer_organisation();
  IF n = 0 THEN
    RAISE EXCEPTION 'T7.8 : aucune table à "organizationId" trouvée (schéma inattendu).';
  END IF;
  SELECT string_agg("table", ', ') INTO manquantes FROM public.rls_tables_attendues() WHERE NOT rls_actif OR NOT politique;
  IF manquantes IS NOT NULL THEN
    RAISE EXCEPTION 'T7.8 : RLS incomplet sur %', manquantes;
  END IF;
  RAISE NOTICE 'T7.8 : RLS org_isolation actif sur % tables.', n;
END $$;
