-- Import de l'historique, lot H2 (extraction IA) : colonnes ADDITIVES seulement (aucune perte possible).
-- AlterTable
ALTER TABLE "ImportHistorique" ADD COLUMN     "raisonPause" TEXT;

-- AlterTable
ALTER TABLE "LigneHistorique" ADD COLUMN     "categorie" TEXT,
ADD COLUMN     "sku" TEXT;
