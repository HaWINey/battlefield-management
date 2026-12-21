-- Retour complet des migrations de l'étape 0 (branche fondations-etape0), à passer AVANT de redémarrer
-- l'image d'avant (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-fondations-retour.sql
--   puis : bash scripts/portail-base.sh (recrée les vues portail.* supprimées ici)
-- Répété le 2026-11-15 sur une copie de la prod : retour rc=0, l'image d'avant démarre (« Schéma à jour »).
--
-- Migrations défaites (toutes additives), dans l'ordre inverse :
--   20261115220000_journal_immuable              triggers + fonctions (aucune donnée)
--   20261115215419_roles_charge_projet_comptable valeurs d'enum Role CHARGE_PROJET, COMPTABLE
--   20261115214511_deux_facteurs                 tables UserTwoFactor, LoginEvent
--   20261115214116_feature_flags                 table FeatureFlag + valeur d'enum AuditEntity ORGANISATION
--   20261115213517_organisation                  tables Organization, OrganizationSettings (ligne org_principale)
--
-- PERTES (données créées APRÈS la bascule seulement) : inscriptions 2FA et codes de secours (à refaire au
-- prochain déploiement), journal des connexions, modules activés, modifications de l'identité faites dans
-- /admin/entreprise (l'ancienne image a les valeurs de Exemple en dur), lignes du journal d'audit « ORGANISATION ».
-- Un compte passé CHARGE_PROJET ou COMPTABLE redevient OFFICE (l'ancienne image ne connaît pas ces rôles).
--
-- Types enum : Postgres n'a pas « DROP VALUE » → type recréé (les vues portail.compte / portail.punch qui
-- lisent "User".role sont supprimées d'abord, puis recréées par portail-base.sh).

BEGIN;

-- 20261115220000_journal_immuable
DROP TRIGGER IF EXISTS journal_line_immuable ON "JournalLine";
DROP TRIGGER IF EXISTS journal_entry_immuable ON "JournalEntry";
DROP FUNCTION IF EXISTS journal_line_immuable();
DROP FUNCTION IF EXISTS journal_entry_immuable();

-- 20261115214511_deux_facteurs / 20261115214116_feature_flags / 20261115213517_organisation
DROP TABLE IF EXISTS "LoginEvent";
DROP TABLE IF EXISTS "UserTwoFactor";
DROP TABLE IF EXISTS "FeatureFlag";
DROP TABLE IF EXISTS "OrganizationSettings";
DROP TABLE IF EXISTS "Organization";

-- Vues du portail qui lisent User.role / AuditLog (recréées par portail-base.sh)
DROP VIEW IF EXISTS portail.compte CASCADE;
DROP VIEW IF EXISTS portail.punch CASCADE;

-- 20261115215419_roles_charge_projet_comptable : Role sans CHARGE_PROJET, COMPTABLE (comptes éventuels → OFFICE)
UPDATE "User" SET role = 'OFFICE' WHERE role::text IN ('CHARGE_PROJET', 'COMPTABLE');
ALTER TYPE "Role" RENAME TO "Role_fondations";
CREATE TYPE "Role" AS ENUM ('SUPERADMIN', 'ADMIN', 'OFFICE', 'FIELD', 'SOUS_TRAITANT');
ALTER TABLE "User" ALTER COLUMN role DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN role TYPE "Role" USING role::text::"Role";
ALTER TABLE "User" ALTER COLUMN role SET DEFAULT 'OFFICE';
DROP TYPE "Role_fondations";

-- 20261115214116_feature_flags : AuditEntity sans ORGANISATION (lignes d'audit de l'entreprise supprimées)
DELETE FROM "AuditLog" WHERE "entityType"::text = 'ORGANISATION';
ALTER TYPE "AuditEntity" RENAME TO "AuditEntity_fondations";
CREATE TYPE "AuditEntity" AS ENUM ('CLIENT','LEAD','PROJECT','QUOTE','TODO','SCHEDULE_TASK','USER','TIME_CLOCK','INVOICE','SOUS_TRAITANT','CAMPAGNE','VEHICULE','REFERENCEMENT','FICHE_PIECE','FOURNISSEUR','PORTAIL_SOUS_TRAITANT');
ALTER TABLE "AuditLog" ALTER COLUMN "entityType" TYPE "AuditEntity" USING "entityType"::text::"AuditEntity";
DROP TYPE "AuditEntity_fondations";

DELETE FROM "_prisma_migrations" WHERE migration_name IN (
  '20261115213517_organisation', '20261115214116_feature_flags', '20261115214511_deux_facteurs',
  '20261115215419_roles_charge_projet_comptable', '20261115220000_journal_immuable');

COMMIT;
