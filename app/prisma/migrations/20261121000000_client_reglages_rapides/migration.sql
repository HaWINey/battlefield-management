-- CreateEnum
CREATE TYPE "ClientAttente" AS ENUM ('CLIENT', 'FOURNISSEUR', 'NOUS');

-- CreateEnum
CREATE TYPE "ClientPriorite" AS ENUM ('NORMALE', 'HAUTE', 'CHAUD');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "assignedToId" TEXT,
ADD COLUMN     "attenteDe" "ClientAttente",
ADD COLUMN     "attenteDepuis" TIMESTAMP(3),
ADD COLUMN     "attenteNote" TEXT,
ADD COLUMN     "priorite" "ClientPriorite" NOT NULL DEFAULT 'NORMALE',
ADD COLUMN     "prochainSuiviLe" TIMESTAMP(3),
ADD COLUMN     "prochainSuiviNote" TEXT;

-- CreateIndex
CREATE INDEX "Client_assignedToId_idx" ON "Client"("assignedToId");

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
