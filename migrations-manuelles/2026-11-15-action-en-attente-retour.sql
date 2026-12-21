-- RETOUR de la migration Prisma 20261115220000_action_en_attente (file d'approbation des outils MCP sensibles).
-- À appliquer AVANT de redémarrer une image d'avant cette migration (sinon le contrôle d'écart refuse de démarrer).
-- Perte : les actions en attente / décidées (journal des approbations) — exporter d'abord si besoin :
--   docker exec crm-postgres psql -U crm -d crm -c '\copy "ActionEnAttente" TO STDOUT CSV HEADER' > backups/action-en-attente-<date>.csv
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-15-action-en-attente-retour.sql
BEGIN;
DROP TABLE IF EXISTS "ActionEnAttente";
DROP TYPE IF EXISTS "StatutActionEnAttente";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261115220000_action_en_attente';
COMMIT;
