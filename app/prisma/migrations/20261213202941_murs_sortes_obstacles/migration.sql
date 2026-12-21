-- CreateEnum
CREATE TYPE "GenreMur" AS ENUM ('PLEIN', 'DEMI', 'OUVERT', 'VITRE');

-- CreateEnum
CREATE TYPE "StatutMur" AS ENUM ('EXISTANT', 'A_DEMOLIR', 'A_CONSTRUIRE');

-- CreateEnum
CREATE TYPE "NatureMur" AS ENUM ('CLOISON', 'PORTEUR', 'EXTERIEUR', 'MITOYEN', 'FONDATION');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TypeElementPiece" ADD VALUE 'COLONNE';
ALTER TYPE "TypeElementPiece" ADD VALUE 'GAINE';
ALTER TYPE "TypeElementPiece" ADD VALUE 'POUTRE';
ALTER TYPE "TypeElementPiece" ADD VALUE 'RETOMBEE';
ALTER TYPE "TypeElementPiece" ADD VALUE 'PRISE';
ALTER TYPE "TypeElementPiece" ADD VALUE 'PRISE_240';
ALTER TYPE "TypeElementPiece" ADD VALUE 'INTERRUPTEUR';
ALTER TYPE "TypeElementPiece" ADD VALUE 'DRAIN';
ALTER TYPE "TypeElementPiece" ADD VALUE 'GAZ';

-- AlterTable
ALTER TABLE "MurPiece" ADD COLUMN     "aplombMm" INTEGER,
ADD COLUMN     "epaisseurMm" INTEGER,
ADD COLUMN     "genre" "GenreMur" NOT NULL DEFAULT 'PLEIN',
ADD COLUMN     "hauteurEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
ADD COLUMN     "hauteurMm" INTEGER,
ADD COLUMN     "nature" "NatureMur",
ADD COLUMN     "statut" "StatutMur" NOT NULL DEFAULT 'EXISTANT';
