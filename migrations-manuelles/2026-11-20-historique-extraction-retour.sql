-- Retour de la migration 20261120180000_historique_extraction (import de l'historique, lot H2).
-- À lancer AVANT de remettre une image d'avant H2, sinon elle refuse de démarrer (écart de schéma).
-- Perte : la raison de pause des lots, la catégorie et le code produit des lignes extraites par l'IA (les lignes restent).
-- Les jobs EXTRACTION_HISTORIQUE en file seraient « type inconnu » pour une image d'avant : on les annule.
BEGIN;
ALTER TABLE "ImportHistorique" DROP COLUMN IF EXISTS "raisonPause";
ALTER TABLE "LigneHistorique" DROP COLUMN IF EXISTS "categorie", DROP COLUMN IF EXISTS "sku";
UPDATE "ScheduledJob" SET status = 'CANCELLED' WHERE type = 'EXTRACTION_HISTORIQUE' AND status IN ('PENDING', 'RUNNING');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261120180000_historique_extraction';
COMMIT;
