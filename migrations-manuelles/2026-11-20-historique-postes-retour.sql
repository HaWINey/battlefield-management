-- Retour de la migration 20261120210000_historique_postes (import de l'historique, lot H4).
-- À lancer AVANT de remettre une image d'avant H4, sinon elle refuse de démarrer (écart de schéma).
-- Perte : les indices de prix saisis (IndicePrix) et, sur les propositions, la clé, la section, le titre, le poste, les
-- sources et l'ordre (les propositions elles-mêmes restent ; les valeurs déjà acceptées au catalogue restent toutes).
BEGIN;
DROP INDEX IF EXISTS "PropositionHistorique_organizationId_propositionEstimateurI_idx";
ALTER TABLE "PropositionHistorique" DROP COLUMN IF EXISTS "cle", DROP COLUMN IF EXISTS "dependances", DROP COLUMN IF EXISTS "indicative",
  DROP COLUMN IF EXISTS "ordre", DROP COLUMN IF EXISTS "posteCle", DROP COLUMN IF EXISTS "section", DROP COLUMN IF EXISTS "sources",
  DROP COLUMN IF EXISTS "titre";
DROP TABLE IF EXISTS "IndicePrix";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261120210000_historique_postes';
COMMIT;
