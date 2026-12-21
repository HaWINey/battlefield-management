-- Vague 22 (L9-04) : les machines dans la flotte, avec leurs heures moteur. Migration ADDITIVE.
-- Retour :
--   DROP TABLE "ReleveCompteur";
--   ALTER TABLE "VehicleMaintenance" DROP COLUMN "heuresMoteur";
--   ALTER TABLE "Vehicle" DROP CONSTRAINT "Vehicle_equipmentTypeId_fkey";
--   ALTER TABLE "Vehicle" DROP COLUMN "equipmentTypeId", DROP COLUMN "heuresMoteur", DROP COLUMN "heuresMoteurLe";

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "equipmentTypeId" TEXT,
ADD COLUMN     "heuresMoteur" DECIMAL(10,1),
ADD COLUMN     "heuresMoteurLe" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "VehicleMaintenance" ADD COLUMN     "heuresMoteur" DECIMAL(10,1);

-- CreateTable
CREATE TABLE "ReleveCompteur" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "heures" DECIMAL(10,1),
    "km" INTEGER,
    "source" TEXT NOT NULL,
    "auteurId" TEXT,
    "projectId" TEXT,
    "idClient" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleveCompteur_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReleveCompteur_vehicleId_date_idx" ON "ReleveCompteur"("vehicleId", "date");

-- CreateIndex
CREATE INDEX "ReleveCompteur_organizationId_idx" ON "ReleveCompteur"("organizationId");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_equipmentTypeId_fkey" FOREIGN KEY ("equipmentTypeId") REFERENCES "EquipmentType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleveCompteur" ADD CONSTRAINT "ReleveCompteur_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleveCompteur" ADD CONSTRAINT "ReleveCompteur_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : politique org_isolation sur la nouvelle table d'organisation.
SELECT public.rls_appliquer_organisation();
