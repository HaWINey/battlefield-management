-- Retour de la migration 20261119040000_campagnes_pub_detail (campagnes pub au niveau des pubs).
-- À lancer AVANT de remettre une image d'avant (crm-crm-app:retour-avant-campagnes-pub), sinon elle refuse de démarrer.
-- Perte : seulement les copies synchronisées depuis Meta / Google (re-synchronisables). AdInsight n'est pas touché.
BEGIN;
DROP TABLE IF EXISTS "AdInsightDetail";
DROP TABLE IF EXISTS "AdEntity";
DROP TYPE IF EXISTS "AdLevel";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261119040000_campagnes_pub_detail';
COMMIT;
