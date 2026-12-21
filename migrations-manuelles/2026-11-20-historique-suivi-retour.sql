-- Retour des migrations 20261120230000_historique_gabarits PUIS 20261120220000_historique_suivi (import de
-- l'historique : gabarits de soumission, suivi des valeurs acceptées). À lancer AVANT de remettre une image d'avant,
-- sinon elle refuse de démarrer (écart de schéma).
-- Perte : les gabarits de soumission propres aux organisations (textes acceptés depuis l'historique), leurs propositions
-- et provenances, et la raison / date « à revoir » des propositions. Les valeurs « À revoir » repassent « Acceptée »
-- (l'image d'avant ne sait pas les traiter ; le catalogue lui-même n'est pas touché).
BEGIN;
-- 20261120230000_historique_gabarits
DELETE FROM "ProvenanceHistorique" WHERE "cibleType" = 'GabaritSoumission';
DELETE FROM "PropositionHistorique" WHERE "cibleType" = 'GabaritSoumission';
DROP TABLE IF EXISTS "GabaritSoumissionOrganisation";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261120230000_historique_gabarits';
-- 20261120220000_historique_suivi
UPDATE "PropositionHistorique" SET statut = 'ACCEPTEE' WHERE statut = 'A_REVOIR';
ALTER TABLE "PropositionHistorique" DROP COLUMN IF EXISTS "raisonRevoir", DROP COLUMN IF EXISTS "aRevoirLe";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261120220000_historique_suivi';
COMMIT;
