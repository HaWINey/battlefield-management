-- Lot 5, vague 1 (L5-02, + colonnes de L5-04 regroupées ici) : clés d'idempotence de la file hors ligne du terrain.
-- Migration ADDITIVE (colonnes nullables ou avec défaut, index uniques ; NULL jamais en conflit). Aucune perte.
-- Retour :
--   DROP INDEX "TimeClockEntry_organizationId_idClient_key"; DROP INDEX "TimeClockEntry_organizationId_idClientSortie_key";
--   DROP INDEX "TimeClockBreak_organizationId_idClient_key"; DROP INDEX "Document_organizationId_idClient_key";
--   DROP INDEX "PunchListItem_organizationId_idClient_key"; DROP INDEX "ChangeOrder_organizationId_idClient_key";
--   ALTER TABLE "TimeClockEntry" DROP COLUMN "idClient", DROP COLUMN "idClientSortie", DROP COLUMN "horsLigne",
--     DROP COLUMN "clockInAppareil", DROP COLUMN "clockOutAppareil";
--   ALTER TABLE "TimeClockBreak" DROP COLUMN "idClient"; ALTER TABLE "Document" DROP COLUMN "idClient";
--   ALTER TABLE "PunchListItem" DROP COLUMN "idClient"; ALTER TABLE "ChangeOrder" DROP COLUMN "idClient";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261218100000_terrain_hors_ligne_idclient';

-- AlterTable
ALTER TABLE "ChangeOrder" ADD COLUMN     "idClient" TEXT;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "idClient" TEXT;

-- AlterTable
ALTER TABLE "PunchListItem" ADD COLUMN     "idClient" TEXT;

-- AlterTable
ALTER TABLE "TimeClockBreak" ADD COLUMN     "idClient" TEXT;

-- AlterTable
ALTER TABLE "TimeClockEntry" ADD COLUMN     "clockInAppareil" TIMESTAMP(3),
ADD COLUMN     "clockOutAppareil" TIMESTAMP(3),
ADD COLUMN     "horsLigne" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "idClient" TEXT,
ADD COLUMN     "idClientSortie" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ChangeOrder_organizationId_idClient_key" ON "ChangeOrder"("organizationId", "idClient");

-- CreateIndex
CREATE UNIQUE INDEX "Document_organizationId_idClient_key" ON "Document"("organizationId", "idClient");

-- CreateIndex
CREATE UNIQUE INDEX "PunchListItem_organizationId_idClient_key" ON "PunchListItem"("organizationId", "idClient");

-- CreateIndex
CREATE UNIQUE INDEX "TimeClockBreak_organizationId_idClient_key" ON "TimeClockBreak"("organizationId", "idClient");

-- CreateIndex
CREATE UNIQUE INDEX "TimeClockEntry_organizationId_idClient_key" ON "TimeClockEntry"("organizationId", "idClient");

-- CreateIndex
CREATE UNIQUE INDEX "TimeClockEntry_organizationId_idClientSortie_key" ON "TimeClockEntry"("organizationId", "idClientSortie");
