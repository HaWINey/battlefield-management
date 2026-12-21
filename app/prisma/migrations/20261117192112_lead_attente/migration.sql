-- CreateEnum
CREATE TYPE "AttenteDe" AS ENUM ('CLIENT', 'FOURNISSEUR');

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "attenteDe" "AttenteDe",
ADD COLUMN     "attenteDepuis" TIMESTAMP(3),
ADD COLUMN     "attenteNote" TEXT;
