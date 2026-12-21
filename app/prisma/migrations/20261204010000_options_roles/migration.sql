-- CreateEnum
CREATE TYPE "RoleOption" AS ENUM ('BASE', 'CHOIX', 'AJOUT');

-- AlterTable
ALTER TABLE "QuoteLineItem" ADD COLUMN     "groupe" TEXT,
ADD COLUMN     "parDefaut" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requiert" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "role" "RoleOption";

