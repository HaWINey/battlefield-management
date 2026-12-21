-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Rôle Postgres crm_app — connexion de l'APPLICATION, filtrée par Row Level Security (étape 7 R3, reste de T7.8).
--
-- Avant : l'app se connectait en `crm` (SUPERUSER, propriétaire des tables) → RLS contourné : la séparation
-- des entreprises reposait sur le code seulement (prismaPourOrg + garde de lib/prisma.ts). Après : l'app
-- (DATABASE_URL_APP) se connecte en crm_app, NOSUPERUSER / NOBYPASSRLS / non propriétaire → chaque requête sur une
-- table scopée ne voit QUE l'organisation posée dans app.org_id (lib/prisma.ts la pose) ; sans app.org_id, la
-- politique LÈVE UNE ERREUR (fonction public.org_courante(), migration 20261116220000_rls_erreur_sans_org).
-- Restent en `crm` (DATABASE_URL) : migrations (entrypoint), pg_dump, client « plateforme » (lib/prisma.ts :
-- prismaPlateforme — réservation des jobs, contrôles de toutes les organisations), scripts ponctuels.
--
-- NE FAIT PARTIE D'AUCUNE MIGRATION PRISMA. Idempotent : relançable (à relancer si un objet est créé hors
-- des privilèges par défaut). Mot de passe passé en paramètre psql, jamais écrit ici :
--
--   read -rs PW && docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 -v pw="$PW" \
--     < migrations-manuelles/2026-11-16-crm-app.sql ; unset PW
--
-- puis dans le .env du dépôt :  DATABASE_URL_APP=postgresql://crm_app:<PW>@crm-postgres:5432/crm?schema=public
-- Retour : retirer DATABASE_URL_APP (l'app repasse en crm), puis éventuellement DROP OWNED BY crm_app; DROP ROLE crm_app;
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
\set ON_ERROR_STOP on
\if :{?pw}
\else
  \echo '✗ mot de passe absent : relancer avec -v pw=... (rien n''est fait).'
  \quit
\endif

BEGIN;
SELECT set_config('crm.pw_app', :'pw', true) AS _pw \gset
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app') THEN
    EXECUTE format('CREATE ROLE crm_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', current_setting('crm.pw_app'));
  ELSE
    EXECUTE format('ALTER ROLE crm_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', current_setting('crm.pw_app'));
  END IF;
END $$;
SELECT set_config('crm.pw_app', '', true) AS _pw \gset

DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO crm_app', current_database()); END $$;
GRANT USAGE ON SCHEMA public TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO crm_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO crm_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO crm_app;
-- Tables et séquences créées plus tard par les migrations (rôle qui les crée = propriétaire de la base).
DO $$ DECLARE proprio text; BEGIN
  SELECT pg_get_userbyid(datdba) INTO proprio FROM pg_database WHERE datname = current_database();
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO crm_app', proprio);
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO crm_app', proprio);
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO crm_app', proprio);
END $$;
-- Les migrations restent l'affaire du propriétaire : crm_app ne peut ni lire ni écrire leur journal.
REVOKE ALL ON TABLE public."_prisma_migrations" FROM crm_app;
-- Fonctions d'administration RLS : jamais pour l'app.
REVOKE EXECUTE ON FUNCTION public.rls_appliquer_organisation() FROM crm_app;

DO $$ DECLARE r record; BEGIN
  SELECT rolsuper, rolbypassrls INTO r FROM pg_roles WHERE rolname = 'crm_app';
  IF r.rolsuper OR r.rolbypassrls THEN RAISE EXCEPTION 'crm_app ne doit être ni SUPERUSER ni BYPASSRLS'; END IF;
END $$;
COMMIT;
\echo '✓ rôle crm_app prêt (NOSUPERUSER, NOBYPASSRLS, droits DML sur public sauf _prisma_migrations).'
