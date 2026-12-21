-- Défait la migration 20261117192112_lead_attente (retour à l'image d'avant).
ALTER TABLE "Lead" DROP COLUMN IF EXISTS "attenteDe", DROP COLUMN IF EXISTS "attenteDepuis", DROP COLUMN IF EXISTS "attenteNote";
DROP TYPE IF EXISTS "AttenteDe";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261117192112_lead_attente';
