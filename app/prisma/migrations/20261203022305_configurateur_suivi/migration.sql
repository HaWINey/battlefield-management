-- AlterTable
ALTER TABLE "ConfigurateurChoix" ADD COLUMN     "libelle" TEXT;

-- AlterTable
ALTER TABLE "ConfigurateurPartage" ADD COLUMN     "suivi" JSONB NOT NULL DEFAULT '{}';
