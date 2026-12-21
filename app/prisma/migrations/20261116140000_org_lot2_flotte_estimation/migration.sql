-- Étape 7, lot 2 (flotte, achats, fournisseurs, catalogue d'estimation) : organizationId sur 17 tables,
-- règle R1 en 3 temps dans UNE migration (une transaction Postgres), comme le lot 1.
-- Volumes en prod au 2026-11-16 (SELECT count(*)) : Vehicle 2, Vendor 555, PurchaseOrder 0, POLineItem 0,
-- Material 155, VendorPrice 32, VendorDeliveryRule 0, SupplierPriceRequest 0, EquipmentType 13, WorkTask 48,
-- WorkTaskEquipment 11, TaskProductivityObservation 0, Assembly 29, AssemblyLine 190, EstimateFactor 6,
-- EstimateConstant 17, PricingPolicy 2 (≈ 1 060 lignes en tout) → UPDATE et index de quelques millisecondes.
-- Aucun trigger sur ces tables. ProductListing (13 636 lignes) reste GLOBAL (catalogue commun, module 13 R11) :
-- pas touché ; ses liens materialId / vendorId pointent vers des lignes d'une organisation.
-- Uniques globales → composites avec l'organisation : Material.code, EquipmentType.code, WorkTask.code,
-- Assembly (code, version), EstimateFactor.code, EstimateConstant.cle. Aucune perte de données : on ajoute
-- une colonne et on remplace des index par des index plus larges (les valeurs existantes restent uniques).
-- Dépend de 20261115213517_organisation (ligne « org_principale »).

-- (a) colonnes nullables
ALTER TABLE "Vehicle" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "Vendor" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "PurchaseOrder" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "POLineItem" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "Material" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "VendorPrice" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "VendorDeliveryRule" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "SupplierPriceRequest" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "EquipmentType" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "WorkTask" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "WorkTaskEquipment" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "TaskProductivityObservation" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "Assembly" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "AssemblyLine" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "EstimateFactor" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "EstimateConstant" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "PricingPolicy" ADD COLUMN "organizationId" TEXT;

-- (b) backfill : tout l'existant appartient à Exemple
UPDATE "Vehicle" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "Vendor" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "PurchaseOrder" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "POLineItem" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "Material" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "VendorPrice" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "VendorDeliveryRule" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "SupplierPriceRequest" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "EquipmentType" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "WorkTask" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "WorkTaskEquipment" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "TaskProductivityObservation" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "Assembly" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "AssemblyLine" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "EstimateFactor" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "EstimateConstant" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "PricingPolicy" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;

-- (c) NOT NULL + clés étrangères + index ; uniques composites avec l'organisation
ALTER TABLE "Vehicle" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Vendor" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "PurchaseOrder" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "POLineItem" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Material" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "VendorPrice" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "VendorDeliveryRule" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "SupplierPriceRequest" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "EquipmentType" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "WorkTask" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "WorkTaskEquipment" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "TaskProductivityObservation" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Assembly" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "AssemblyLine" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "EstimateFactor" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "EstimateConstant" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "PricingPolicy" ALTER COLUMN "organizationId" SET NOT NULL;

-- DropIndex
DROP INDEX "Assembly_code_version_key";

-- DropIndex
DROP INDEX "EquipmentType_code_key";

-- DropIndex
DROP INDEX "EstimateConstant_cle_key";

-- DropIndex
DROP INDEX "EstimateFactor_code_key";

-- DropIndex
DROP INDEX "Material_code_key";

-- DropIndex
DROP INDEX "TaskProductivityObservation_workTaskCode_date_idx";

-- DropIndex
DROP INDEX "Vehicle_statut_idx";

-- DropIndex
DROP INDEX "WorkTask_code_key";

-- CreateIndex
CREATE UNIQUE INDEX "Assembly_organizationId_code_version_key" ON "Assembly"("organizationId", "code", "version");

-- CreateIndex
CREATE INDEX "AssemblyLine_organizationId_idx" ON "AssemblyLine"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentType_organizationId_code_key" ON "EquipmentType"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateConstant_organizationId_cle_key" ON "EstimateConstant"("organizationId", "cle");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateFactor_organizationId_code_key" ON "EstimateFactor"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Material_organizationId_code_key" ON "Material"("organizationId", "code");

-- CreateIndex
CREATE INDEX "POLineItem_organizationId_idx" ON "POLineItem"("organizationId");

-- CreateIndex
CREATE INDEX "PricingPolicy_organizationId_idx" ON "PricingPolicy"("organizationId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_organizationId_idx" ON "PurchaseOrder"("organizationId");

-- CreateIndex
CREATE INDEX "SupplierPriceRequest_organizationId_idx" ON "SupplierPriceRequest"("organizationId");

-- CreateIndex
CREATE INDEX "TaskProductivityObservation_organizationId_workTaskCode_dat_idx" ON "TaskProductivityObservation"("organizationId", "workTaskCode", "date");

-- CreateIndex
CREATE INDEX "Vehicle_organizationId_statut_idx" ON "Vehicle"("organizationId", "statut");

-- CreateIndex
CREATE INDEX "Vendor_organizationId_idx" ON "Vendor"("organizationId");

-- CreateIndex
CREATE INDEX "VendorDeliveryRule_organizationId_idx" ON "VendorDeliveryRule"("organizationId");

-- CreateIndex
CREATE INDEX "VendorPrice_organizationId_idx" ON "VendorPrice"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkTask_organizationId_code_key" ON "WorkTask"("organizationId", "code");

-- CreateIndex
CREATE INDEX "WorkTaskEquipment_organizationId_idx" ON "WorkTaskEquipment"("organizationId");

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POLineItem" ADD CONSTRAINT "POLineItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskProductivityObservation" ADD CONSTRAINT "TaskProductivityObservation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskEquipment" ADD CONSTRAINT "WorkTaskEquipment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentType" ADD CONSTRAINT "EquipmentType_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorPrice" ADD CONSTRAINT "VendorPrice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorDeliveryRule" ADD CONSTRAINT "VendorDeliveryRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPriceRequest" ADD CONSTRAINT "SupplierPriceRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assembly" ADD CONSTRAINT "Assembly_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssemblyLine" ADD CONSTRAINT "AssemblyLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateFactor" ADD CONSTRAINT "EstimateFactor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateConstant" ADD CONSTRAINT "EstimateConstant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingPolicy" ADD CONSTRAINT "PricingPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Retour : migrations-manuelles/2026-11-16-org-lot2-retour.sql (ordre inverse ; aucune perte pour Exemple).
