-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Rôle Postgres mcp_readonly — connexion de l'outil MCP `requete_sql` (plan de sécurité, 2026-11-15).
--
-- Avant : requete_sql roulait avec le rôle `crm` (SUPERUSER, CREATEROLE, BYPASSRLS) ; son filtre de
-- mots-clés se contournait (query_to_xml('…'), alias de colonnes) → jetons OAuth d'AppSetting,
-- hachages de mots de passe, pg_read_file. Après : le CODE refuse l'outil si DATABASE_URL_MCP_READONLY
-- est absente, et ce rôle n'a, côté Postgres, que le droit de LIRE ce qui ne contient aucun secret.
--
-- NE FAIT PARTIE D'AUCUNE MIGRATION PRISMA (rôle et droits = hors schéma). Idempotent : relançable.
-- Mot de passe passé en paramètre psql, jamais écrit ici ni dans l'historique du shell :
--
--   read -rs PW && docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 -v pw="$PW" \
--     < migrations-manuelles/2026-11-15-mcp-readonly.sql ; unset PW
--
-- puis dans le .env du dépôt :
--   DATABASE_URL_MCP_READONLY=postgresql://mcp_readonly:<PW encodé URL>@crm-postgres:5432/crm?schema=public&connection_limit=2
--
-- Exclus (aucun SELECT) :
--   - tables : "AppSetting" (jetons OAuth Gmail/Meta/Google Ads, réglages), "JetonActivation"
--     (empreintes des jetons d'activation de compte), "PushAbonnement" (clés push endpoint/p256dh/auth),
--     "_prisma_migrations" ;
--   - colonnes : "User"."passwordHash", "Resource"."pinHash", "PartageFichier"."jeton" (liens de partage
--     actifs), "VisualiseurRendu"."ipHash" (empreinte d'IP, Loi 25).
--   Il n'existe PAS de tables Account/Session/VerificationToken d'Auth.js (sessions JWT) ni de tables
--   OAuth du MCP (jetons signés, codes en mémoire, génération dans AppSetting) : rien d'autre à exclure.
--   ("Account" du schéma = plan comptable, lisible.)
-- Après chaque migration Prisma qui AJOUTE une colonne de secret à une table existante : relancer ce
-- fichier (les tables à colonnes exclues ont des droits PAR COLONNE, recalculés ici).
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
\set ON_ERROR_STOP on
\if :{?pw}
\else
  \echo '✗ mot de passe absent : relancer avec -v pw=... (rien n''est fait).'
  \quit
\endif

BEGIN;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_readonly') THEN
    CREATE ROLE mcp_readonly;
  END IF;
END $$;
ALTER ROLE mcp_readonly WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5 PASSWORD :'pw';
ALTER ROLE mcp_readonly SET default_transaction_read_only = on;
ALTER ROLE mcp_readonly SET statement_timeout = '5s';
ALTER ROLE mcp_readonly SET idle_in_transaction_session_timeout = '15s';

-- Base et schéma : connexion + usage, rien d'autre (pas de CREATE, pas de TEMP).
REVOKE ALL ON DATABASE crm FROM mcp_readonly;
GRANT CONNECT ON DATABASE crm TO mcp_readonly;
REVOKE CREATE ON SCHEMA public FROM mcp_readonly;
GRANT USAGE ON SCHEMA public TO mcp_readonly;

-- Repart de zéro sur les tables du schéma public (relance = même résultat).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM mcp_readonly;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM mcp_readonly;

DO $$
DECLARE
  t record;
  cols text;
  tables_exclues  text[] := ARRAY['AppSetting', 'JetonActivation', 'PushAbonnement', 'PlatformAccessLog', 'PlatformSession', 'Annonce', '_prisma_migrations'];
  -- table → colonnes exclues
  colonnes_exclues jsonb := '{"User": ["passwordHash"], "Resource": ["pinHash"], "PartageFichier": ["jeton"], "VisualiseurRendu": ["ipHash"]}';
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm', 'p')
  LOOP
    CONTINUE WHEN t.relname = ANY (tables_exclues);
    IF colonnes_exclues ? t.relname THEN
      SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO cols
      FROM pg_attribute a
      WHERE a.attrelid = format('public.%I', t.relname)::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND NOT (a.attname = ANY (ARRAY(SELECT jsonb_array_elements_text(colonnes_exclues -> t.relname))));
      EXECUTE format('GRANT SELECT (%s) ON public.%I TO mcp_readonly', cols, t.relname);
    ELSE
      EXECUTE format('GRANT SELECT ON public.%I TO mcp_readonly', t.relname);
    END IF;
  END LOOP;
END $$;

-- Tables FUTURES créées par crm (migrations Prisma) : lisibles d'office.
-- ⚠ Une future table de secrets serait donc lisible : l'ajouter à tables_exclues ci-dessus et relancer.
ALTER DEFAULT PRIVILEGES FOR ROLE crm IN SCHEMA public GRANT SELECT ON TABLES TO mcp_readonly;

-- Aucun accès aux autres schémas applicatifs (portail : vues du portail des sous-traitants).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'portail') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA portail FROM mcp_readonly';
  END IF;
END $$;

COMMIT;

-- Contrôle rapide (doit afficher f / f / t) :
SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = 'mcp_readonly';

-- Note : pg_read_file, pg_ls_dir, lo_import, COPY … PROGRAM restent réservés aux superutilisateurs et aux
-- rôles pg_read_server_files / pg_execute_server_program, dont mcp_readonly n'est pas membre.
-- query_to_xml('…') s'exécute AVEC LES DROITS de mcp_readonly : il ne lit rien de plus que ci-dessus.

-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- RETOUR (défaire) — d'abord retirer DATABASE_URL_MCP_READONLY de .env (requete_sql est alors refusé,
-- jamais rabattu sur `crm`), recréer crm-app, puis :
--
--   BEGIN;
--   ALTER DEFAULT PRIVILEGES FOR ROLE crm IN SCHEMA public REVOKE SELECT ON TABLES FROM mcp_readonly;
--   REVOKE ALL ON ALL TABLES IN SCHEMA public FROM mcp_readonly;
--   REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM mcp_readonly;
--   REVOKE ALL ON SCHEMA public FROM mcp_readonly;
--   REVOKE ALL ON DATABASE crm FROM mcp_readonly;
--   SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'mcp_readonly';
--   DROP ROLE mcp_readonly;
--   COMMIT;
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
