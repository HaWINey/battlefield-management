-- Vague 22 (L9-05) : QR sur chaque machine, inspection avant usage, bons de travail, pleins. Migration ADDITIVE.
-- Aucune table nouvelle (RLS inchangée).
-- Retour :
--   DROP INDEX "Vehicle_jetonQr_key";
--   ALTER TABLE "Vehicle" DROP COLUMN "jetonQr", DROP COLUMN "enReparation";
--   ALTER TABLE "VehicleMaintenance" DROP COLUMN "statut";
--   ALTER TABLE "VehicleInspection" DROP COLUMN "genre";
--   ALTER TABLE "ReleveCompteur" DROP COLUMN "litres";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261222150000_machines_qr';

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "jetonQr" TEXT,
ADD COLUMN     "enReparation" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "VehicleMaintenance" ADD COLUMN     "statut" TEXT NOT NULL DEFAULT 'FAIT';

-- AlterTable
ALTER TABLE "VehicleInspection" ADD COLUMN     "genre" TEXT NOT NULL DEFAULT 'HEBDO';

-- AlterTable
ALTER TABLE "ReleveCompteur" ADD COLUMN     "litres" DECIMAL(8,1);

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_jetonQr_key" ON "Vehicle"("jetonQr");
