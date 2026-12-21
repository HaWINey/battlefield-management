-- Retour du lot 2 de l'étape 7 (multi-entreprise) : défait SEULEMENT la migration
--   20261116140000_org_lot2_flotte_estimation (organizationId sur flotte, achats, fournisseurs, catalogue d'estimation)
-- dans l'ordre inverse. Le lot 1 et Membership restent (leur retour : 2026-11-16-org-lot1-retour.sql, À PASSER APRÈS
-- celui-ci si on recule jusque-là).
-- À passer AVANT de remettre l'image d'avant (sinon le contrôle d'écart de l'entrypoint refuse de démarrer).
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-org-lot2-retour.sql
--
-- Pertes :
--   - AUCUNE pour Exemple : la colonne ne vaut que 'org_principale' tant qu'aucune autre organisation n'existe.
--   - Lignes d'une AUTRE organisation dans les 17 tables : SUPPRIMÉES (l'ancien schéma ne sait pas les séparer et
--     les anciens uniques globaux Material.code, WorkTask.code, EquipmentType.code, Assembly(code, version),
--     EstimateFactor.code, EstimateConstant.cle seraient en double). Effets des clés étrangères existantes :
--     ProductListing.vendorId CASCADE (produits du catalogue commun d'un fournisseur d'une autre organisation
--     supprimés), ProductListing.materialId SET NULL (produit délié), Expense / RecurringExpense / Vehicle.vendorId et
--     Expense / Bill.vehicleId SET NULL. Bill.vendorId est RESTRICT : si une facture fournisseur pointe vers un
--     fournisseur d'une autre organisation, le script ÉCHOUE et rien n'est fait (transaction) → la traiter d'abord.
BEGIN;

-- Lignes des autres organisations (enfants d'abord ; les cascades font le reste).
DELETE FROM "AssemblyLine"                WHERE "organizationId" <> 'org_principale';
DELETE FROM "Assembly"                    WHERE "organizationId" <> 'org_principale';
DELETE FROM "WorkTaskEquipment"           WHERE "organizationId" <> 'org_principale';
DELETE FROM "WorkTask"                    WHERE "organizationId" <> 'org_principale';
DELETE FROM "EquipmentType"               WHERE "organizationId" <> 'org_principale';
DELETE FROM "TaskProductivityObservation" WHERE "organizationId" <> 'org_principale';
DELETE FROM "VendorPrice"                 WHERE "organizationId" <> 'org_principale';
DELETE FROM "VendorDeliveryRule"          WHERE "organizationId" <> 'org_principale';
DELETE FROM "SupplierPriceRequest"        WHERE "organizationId" <> 'org_principale';
DELETE FROM "Material"                    WHERE "organizationId" <> 'org_principale';
DELETE FROM "POLineItem"                  WHERE "organizationId" <> 'org_principale';
DELETE FROM "PurchaseOrder"               WHERE "organizationId" <> 'org_principale';
DELETE FROM "Vehicle"                     WHERE "organizationId" <> 'org_principale';
DELETE FROM "Vendor"                      WHERE "organizationId" <> 'org_principale';
DELETE FROM "EstimateFactor"              WHERE "organizationId" <> 'org_principale';
DELETE FROM "EstimateConstant"            WHERE "organizationId" <> 'org_principale';
DELETE FROM "PricingPolicy"               WHERE "organizationId" <> 'org_principale';

-- DROP COLUMN emporte la clé étrangère et les index (uniques composites compris) qui portent sur la colonne.
ALTER TABLE "PricingPolicy"               DROP COLUMN "organizationId";
ALTER TABLE "EstimateConstant"            DROP COLUMN "organizationId";
ALTER TABLE "EstimateFactor"              DROP COLUMN "organizationId";
ALTER TABLE "AssemblyLine"                DROP COLUMN "organizationId";
ALTER TABLE "Assembly"                    DROP COLUMN "organizationId";
ALTER TABLE "TaskProductivityObservation" DROP COLUMN "organizationId";
ALTER TABLE "WorkTaskEquipment"           DROP COLUMN "organizationId";
ALTER TABLE "WorkTask"                    DROP COLUMN "organizationId";
ALTER TABLE "EquipmentType"               DROP COLUMN "organizationId";
ALTER TABLE "SupplierPriceRequest"        DROP COLUMN "organizationId";
ALTER TABLE "VendorDeliveryRule"          DROP COLUMN "organizationId";
ALTER TABLE "VendorPrice"                 DROP COLUMN "organizationId";
ALTER TABLE "Material"                    DROP COLUMN "organizationId";
ALTER TABLE "POLineItem"                  DROP COLUMN "organizationId";
ALTER TABLE "PurchaseOrder"               DROP COLUMN "organizationId";
ALTER TABLE "Vendor"                      DROP COLUMN "organizationId";
ALTER TABLE "Vehicle"                     DROP COLUMN "organizationId";

-- Index et uniques d'avant.
CREATE UNIQUE INDEX "WorkTask_code_key" ON "WorkTask"("code");
CREATE INDEX "Vehicle_statut_idx" ON "Vehicle"("statut");
CREATE INDEX "TaskProductivityObservation_workTaskCode_date_idx" ON "TaskProductivityObservation"("workTaskCode", "date");
CREATE UNIQUE INDEX "Material_code_key" ON "Material"("code");
CREATE UNIQUE INDEX "EstimateFactor_code_key" ON "EstimateFactor"("code");
CREATE UNIQUE INDEX "EstimateConstant_cle_key" ON "EstimateConstant"("cle");
CREATE UNIQUE INDEX "EquipmentType_code_key" ON "EquipmentType"("code");
CREATE UNIQUE INDEX "Assembly_code_version_key" ON "Assembly"("code", "version");

DELETE FROM "_prisma_migrations" WHERE migration_name = '20261116140000_org_lot2_flotte_estimation';

COMMIT;
