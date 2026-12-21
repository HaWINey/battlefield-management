-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Retour de la migration 20261117100000_console_plateforme (console de la plateforme, module 13 T13.2/T13.6/T13.10).
-- À lancer AVANT de redémarrer l'image d'avant (contrôle d'écart de l'entrypoint) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-17-console-retour.sql
--
-- ⚠ PERTE : journal de la plateforme (PlatformAccessLog, immuable), sessions Conformité/support, annonces, statut / fin
-- d'essai / notes internes des entreprises, rôle de plateforme, suivi des inscriptions approuvées. Les garder d'abord :
--   docker exec crm-postgres pg_dump -U crm -d crm -t '"PlatformAccessLog"' -t '"PlatformSession"' -t '"Annonce"' \
--     > backups/console-plateforme-<date>.sql
-- Les entrées « Session support » du journal des entreprises (AuditLog) sont GARDÉES, reclassées en « Entreprise »
-- (ORGANISATION) : la valeur SESSION_SUPPORT n'existe pas dans l'image d'avant.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
BEGIN;

DROP TRIGGER IF EXISTS platform_access_log_immuable ON "PlatformAccessLog";
DROP TRIGGER IF EXISTS platform_access_log_immuable_truncate ON "PlatformAccessLog";
DROP FUNCTION IF EXISTS platform_access_log_immuable();
DROP TABLE IF EXISTS "PlatformAccessLog";
DROP TABLE IF EXISTS "PlatformSession";
DROP TABLE IF EXISTS "Annonce";

ALTER TABLE "WaitlistEntry" DROP COLUMN IF EXISTS "approuveeLe", DROP COLUMN IF EXISTS "refuseeLe", DROP COLUMN IF EXISTS "orgCreeeId";
ALTER TABLE "User" DROP COLUMN IF EXISTS "platformRole";
ALTER TABLE "Organization" DROP COLUMN IF EXISTS "statut", DROP COLUMN IF EXISTS "finEssaiLe", DROP COLUMN IF EXISTS "notesInternes";

DROP TYPE IF EXISTS "PlatformRole";
DROP TYPE IF EXISTS "StatutOrganisation";
DROP TYPE IF EXISTS "TypeSessionPlateforme";
DROP TYPE IF EXISTS "NiveauAnnonce";

-- AuditEntity sans SESSION_SUPPORT (Postgres ne retire pas une valeur d'enum : type recréé).
UPDATE "AuditLog" SET "entityType" = 'ORGANISATION' WHERE "entityType" = 'SESSION_SUPPORT';
ALTER TYPE "AuditEntity" RENAME TO "AuditEntity_console";
CREATE TYPE "AuditEntity" AS ENUM ('CLIENT', 'LEAD', 'PROJECT', 'QUOTE', 'INVOICE', 'TODO', 'SCHEDULE_TASK', 'USER', 'TIME_CLOCK',
  'SOUS_TRAITANT', 'CAMPAGNE', 'VEHICULE', 'REFERENCEMENT', 'FICHE_PIECE', 'FOURNISSEUR', 'PORTAIL_SOUS_TRAITANT', 'ORGANISATION');
ALTER TABLE "AuditLog" ALTER COLUMN "entityType" TYPE "AuditEntity" USING ("entityType"::text::"AuditEntity");
DROP TYPE "AuditEntity_console";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261117100000_console_plateforme';
COMMIT;
\echo '✓ console de la plateforme retirée (relancer l''image d''avant).'
