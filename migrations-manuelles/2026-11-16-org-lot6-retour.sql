-- Retour du lot 6 de l'étape 7 (multi-entreprise) : défait SEULEMENT la migration
--   20261116190000_org_lot6_infra (organizationId sur AppSetting, ScheduledJob, AuditLog, ActionEnAttente,
--   PushAbonnement ; clé primaire (organizationId, key) de AppSetting)
-- dans l'ordre inverse. Les lots 1 à 5 et T7.9 restent : leurs retours sont à passer APRÈS celui-ci si on recule plus loin.
-- À passer AVANT de remettre l'image d'avant le lot 6 (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-org-lot6-retour.sql
-- Aucune vue du portail ne lit ces tables.
--
-- Pertes : AUCUNE. Le script REFUSE de s'exécuter (exception, rien n'est fait) si une ligne de ces 5 tables
-- appartient à une autre organisation que 'org_principale' : l'ancien schéma ne sait pas les séparer (AppSetting.key
-- redeviendrait unique globalement, les jobs d'une autre organisation tourneraient dans celle de Exemple). Dans ce
-- cas : décision avec l'admin (exporter puis supprimer les lignes de l'autre organisation, ou ne pas reculer).
-- Jobs : le répartiteur de l'image d'avant reprend les mêmes lignes (même table, mêmes colonnes d'avant).
\set ON_ERROR_STOP 1
BEGIN;

DO $$
DECLARE t text; n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['AppSetting', 'ScheduledJob', 'AuditLog', 'ActionEnAttente', 'PushAbonnement'] LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE "organizationId" <> %L', t, 'org_principale') INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION 'Retour du lot 6 refusé : % ligne(s) de "%" appartiennent à une autre organisation que org_principale.', n, t;
    END IF;
  END LOOP;
END $$;

-- (c) clé primaire composite de AppSetting retirée (les clés de Exemple sont uniques : une seule organisation)
ALTER TABLE "AppSetting" DROP CONSTRAINT "AppSetting_pkey";

-- (a)+(b)+(c) colonne, clé étrangère et index (DROP COLUMN : métadonnée, ni UPDATE ni trigger de ligne)
ALTER TABLE "PushAbonnement"  DROP COLUMN "organizationId";
ALTER TABLE "ActionEnAttente" DROP COLUMN "organizationId";
ALTER TABLE "AuditLog"        DROP COLUMN "organizationId";
ALTER TABLE "ScheduledJob"    DROP COLUMN "organizationId";
ALTER TABLE "AppSetting"      DROP COLUMN "organizationId";

-- Clé primaire d'origine (0_init)
ALTER TABLE "AppSetting" ADD CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key");

DELETE FROM "_prisma_migrations" WHERE migration_name = '20261116190000_org_lot6_infra';

COMMIT;
