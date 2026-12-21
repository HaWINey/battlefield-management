-- Retour de la migration 20261204010000_options_roles (plan 24) : à lancer AVANT de remettre une image d'avant.
BEGIN;
ALTER TABLE "QuoteLineItem" DROP COLUMN IF EXISTS "role", DROP COLUMN IF EXISTS "groupe", DROP COLUMN IF EXISTS "requiert", DROP COLUMN IF EXISTS "parDefaut";
DROP TYPE IF EXISTS "RoleOption";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261204010000_options_roles';
COMMIT;
