-- Retour de la migration 20261120160000_liaisons_pub (comptes pub des entreprises par accès partenaire).
-- À lancer AVANT de remettre une image d'avant, sinon elle refuse de démarrer (écart de schéma).
-- Perte : les demandes de liaison des entreprises (à refaire). Les comptes de Exemple (.env) ne sont pas touchés ;
-- les métriques déjà synchronisées pour une entreprise (AdInsight, AdEntity, AdInsightDetail) restent en place.
BEGIN;
DROP TABLE IF EXISTS "LiaisonPub";
DROP TYPE IF EXISTS "EtatLiaisonPub";
DROP TYPE IF EXISTS "TypeLiaisonPub";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261120160000_liaisons_pub';
COMMIT;
