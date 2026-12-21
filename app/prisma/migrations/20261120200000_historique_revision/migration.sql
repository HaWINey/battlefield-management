-- Import de l'historique, lot H3 (révision humaine) : colonnes ADDITIVES seulement (aucune perte possible).
-- Qui a validé / quand (pièces, observations), trace des corrections de l'en-tête, « à revoir » et alertes en cache.
-- Retour : migrations-manuelles/2026-11-20-historique-revision-retour.sql

-- AlterTable
ALTER TABLE "DocumentHistorique" ADD COLUMN     "aRevoir" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "nbAlertes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "noteRevision" TEXT;

-- AlterTable
ALTER TABLE "ObservationHistorique" ADD COLUMN     "valideLe" TIMESTAMP(3),
ADD COLUMN     "valideParId" TEXT;

-- AlterTable
ALTER TABLE "PieceHistorique" ADD COLUMN     "corrigeLe" TIMESTAMP(3),
ADD COLUMN     "corrigeParId" TEXT,
ADD COLUMN     "origine" JSONB,
ADD COLUMN     "valideLe" TIMESTAMP(3),
ADD COLUMN     "valideParId" TEXT;

-- CreateIndex
CREATE INDEX "DocumentHistorique_organizationId_statut_typeDetecte_idx" ON "DocumentHistorique"("organizationId", "statut", "typeDetecte");

-- Alertes en cache des documents déjà extraits (lots H1-H2) : somme des alertes de leurs pièces.
UPDATE "DocumentHistorique" d
SET "nbAlertes" = s.n
FROM (
  SELECT "documentId", SUM(CASE WHEN jsonb_typeof(alertes) = 'array' THEN jsonb_array_length(alertes) ELSE 0 END)::int AS n
  FROM "PieceHistorique" GROUP BY "documentId"
) s
WHERE s."documentId" = d.id;
