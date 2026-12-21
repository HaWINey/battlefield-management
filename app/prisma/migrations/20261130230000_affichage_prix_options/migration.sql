-- Prix des options sur la page de signature : avant taxes, taxes incluses ou les deux (réglage de l'entreprise,
-- remplaçable par soumission). ADDITIVE. Retour : (notes internes)
-- CreateEnum
CREATE TYPE "AffichagePrixOptions" AS ENUM ('AVANT_TAXES', 'TAXES_INCLUSES', 'LES_DEUX');

-- AlterTable
ALTER TABLE "OrganizationSettings" ADD COLUMN     "affichagePrixOptions" "AffichagePrixOptions" NOT NULL DEFAULT 'LES_DEUX';

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "affichagePrixOptions" "AffichagePrixOptions";
