-- Retour de la migration 20261120200000_historique_revision (import de l'historique, lot H3).
-- À lancer AVANT de remettre une image d'avant H3, sinon elle refuse de démarrer (écart de schéma).
-- Perte : qui a validé et quand (pièces, observations ; le statut VALIDE et DocumentHistorique.revuParId/revuLe restent),
-- l'en-tête d'origine des pièces corrigées, la marque « à revoir » et sa note. Les données extraites et corrigées restent.
BEGIN;
DROP INDEX IF EXISTS "DocumentHistorique_organizationId_statut_typeDetecte_idx";
ALTER TABLE "DocumentHistorique" DROP COLUMN IF EXISTS "aRevoir", DROP COLUMN IF EXISTS "nbAlertes", DROP COLUMN IF EXISTS "noteRevision";
ALTER TABLE "ObservationHistorique" DROP COLUMN IF EXISTS "valideLe", DROP COLUMN IF EXISTS "valideParId";
ALTER TABLE "PieceHistorique" DROP COLUMN IF EXISTS "corrigeLe", DROP COLUMN IF EXISTS "corrigeParId", DROP COLUMN IF EXISTS "origine",
  DROP COLUMN IF EXISTS "valideLe", DROP COLUMN IF EXISTS "valideParId";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261120200000_historique_revision';
COMMIT;
