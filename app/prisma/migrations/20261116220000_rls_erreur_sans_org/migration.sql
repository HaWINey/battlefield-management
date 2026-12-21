-- Reste de T7.8 (R3) : l'APPLICATION passera par le rôle non propriétaire crm_app (migrations-manuelles/2026-11-16-crm-app.sql).
-- Garde-fou : pour crm_app, une requête sur une table scopée SANS app.org_id posé LÈVE UNE ERREUR (au lieu de
-- renvoyer 0 ligne en silence : une requête oubliée se voit tout de suite dans le journal et les tests).
-- Les autres rôles filtrés (mcp_readonly : requete_sql) gardent le comportement d'avant : sans app.org_id, 0 ligne.
-- crm (propriétaire, SUPERUSER) contourne RLS comme avant : AUCUN effet sur l'app tant qu'elle reste en crm.
-- Aucune donnée touchée. Retour : migrations-manuelles/2026-11-16-rls-erreur-retour.sql.

CREATE OR REPLACE FUNCTION public.org_courante()
RETURNS text
LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
DECLARE
  o text := current_setting('app.org_id', true);
BEGIN
  IF (o IS NULL OR o = '') AND current_user = 'crm_app' THEN
    RAISE EXCEPTION 'RLS : app.org_id non posé pour crm_app (requête sur une table d''organisation sans organisation)'
      USING ERRCODE = '42501';
  END IF;
  RETURN NULLIF(o, '');
END $$;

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
    IF t."table" = 'Membership' THEN
      -- Table de la PLATEFORME (hors ORG_SCOPED_MODELS) : l'app y lit les appartenances d'un utilisateur dans toutes
      -- ses organisations (sélecteur, connexion) → entière pour crm_app ; filtrée pour les autres rôles (requete_sql).
      -- CASE (et non OR) : org_courante() n'est jamais évaluée pour crm_app.
      EXECUTE format(
        'CREATE POLICY org_isolation ON public.%I AS PERMISSIVE FOR ALL '
        'USING (CASE WHEN current_user = ''crm_app'' THEN true ELSE "organizationId" = public.org_courante() END) '
        'WITH CHECK (CASE WHEN current_user = ''crm_app'' THEN true ELSE "organizationId" = public.org_courante() END)',
        t."table");
    ELSE
      EXECUTE format(
        'CREATE POLICY org_isolation ON public.%I AS PERMISSIVE FOR ALL '
        'USING ("organizationId" = public.org_courante()) '
        'WITH CHECK ("organizationId" = public.org_courante())',
        t."table");
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.rls_appliquer_organisation() FROM PUBLIC;

DO $$
DECLARE
  n integer;
  manquantes text;
BEGIN
  n := public.rls_appliquer_organisation();
  SELECT string_agg("table", ', ') INTO manquantes FROM public.rls_tables_attendues() WHERE NOT rls_actif OR NOT politique;
  IF manquantes IS NOT NULL THEN
    RAISE EXCEPTION 'RLS incomplet sur %', manquantes;
  END IF;
  RAISE NOTICE 'org_isolation (org_courante) active sur % tables.', n;
END $$;
