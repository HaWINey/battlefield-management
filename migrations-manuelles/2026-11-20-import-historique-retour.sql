-- Retour de la migration 20261120170000_import_historique (import de l'historique, lots H0-H1).
-- À lancer AVANT de remettre une image d'avant, sinon elle refuse de démarrer.
-- Perte : les lots d'import et leurs lignes extraites (les originaux restent au stockage sous historique/ :
-- à effacer à part si on abandonne la fonction). Le catalogue de l'estimateur n'est pas touché.
BEGIN;
DROP TABLE IF EXISTS "ProvenanceHistorique";
DROP TABLE IF EXISTS "PropositionHistorique";
DROP TABLE IF EXISTS "PropositionEstimateur";
DROP TABLE IF EXISTS "ObservationHistorique";
DROP TABLE IF EXISTS "LigneHistorique";
DROP TABLE IF EXISTS "PosteHistorique";
DROP TABLE IF EXISTS "PieceHistorique";
DROP TABLE IF EXISTS "DocumentHistorique";
DROP TABLE IF EXISTS "ImportHistorique";
DROP TYPE IF EXISTS "StatutPropositionHistorique";
DROP TYPE IF EXISTS "StatutPropositionEstimateur";
DROP TYPE IF EXISTS "ModePropositionEstimateur";
DROP TYPE IF EXISTS "NatureLigneHistorique";
DROP TYPE IF EXISTS "IssueSoumissionHistorique";
DROP TYPE IF EXISTS "SourceExtractionHistorique";
DROP TYPE IF EXISTS "StatutRevisionHistorique";
DROP TYPE IF EXISTS "LectureDocumentHistorique";
DROP TYPE IF EXISTS "TypeDocumentHistorique";
DROP TYPE IF EXISTS "StatutDocumentHistorique";
DROP TYPE IF EXISTS "StatutImportHistorique";
UPDATE "Plan" SET features = features - 'import_historique', limites = limites - 'historiquePages' - 'historiqueBudgetUsd', "updatedAt" = now()
WHERE code IN ('BETA', 'OPERATEUR');
DELETE FROM "OrganizationEntitlement" WHERE cle IN ('import_historique', 'historiquePages', 'historiqueBudgetUsd');
DELETE FROM "AppSetting" WHERE key LIKE 'historique:%';
DELETE FROM "CompteurUsage" WHERE cle LIKE 'historique:%';
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261120170000_import_historique';
COMMIT;
