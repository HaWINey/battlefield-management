-- AlterEnum
ALTER TYPE "TypeElementPiece" ADD VALUE 'ESCALIER';
ALTER TYPE "TypeElementPiece" ADD VALUE 'PLATEFORME';

-- AlterTable
ALTER TABLE "ElementPiece" ADD COLUMN     "echappeeEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
ADD COLUMN     "echappeeMm" INTEGER,
ADD COLUMN     "nbMarches" INTEGER;

-- AlterTable
ALTER TABLE "FichePiece" ADD COLUMN     "plancherEcartMm" INTEGER;
