-- Retour complet du déploiement sécurité du 2026-11-15 (deux migrations additives).
BEGIN;
DROP TABLE IF EXISTS "ActionEnAttente";
DROP TYPE IF EXISTS "StatutActionEnAttente";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261115220000_action_en_attente';
DROP TABLE IF EXISTS "LimiteCompteur";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261115200000_limite_compteur';
COMMIT;
