-- A3 : progression du client gardée sur le serveur (brouillon lié au lien du configurateur).
-- Retour : ALTER TABLE "ConfigurateurPartage" DROP COLUMN "brouillon", DROP COLUMN "brouillonLe";
-- AlterTable
ALTER TABLE "ConfigurateurPartage" ADD COLUMN     "brouillon" JSONB,
ADD COLUMN     "brouillonLe" TIMESTAMP(3);
