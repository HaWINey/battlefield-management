-- CreateEnum
CREATE TYPE "PlafondForme" AS ENUM ('PLAT', 'PENTE', 'CATHEDRALE');

-- AlterTable
ALTER TABLE "FichePiece" ADD COLUMN     "plafondBasEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
ADD COLUMN     "plafondBasMm" INTEGER,
ADD COLUMN     "plafondForme" "PlafondForme" NOT NULL DEFAULT 'PLAT';

-- AlterTable
ALTER TABLE "MurPiece" ADD COLUMN     "flecheMm" INTEGER;
