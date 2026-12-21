-- AlterTable
ALTER TABLE "ProductListing" ADD COLUMN     "facteurConversion" DECIMAL(14,6),
ADD COLUMN     "materialId" TEXT;

-- CreateTable
CREATE TABLE "WorkTask" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "categorie" TEXT NOT NULL,
    "unite" TEXT NOT NULL,
    "tauxProduction" DECIMAL(12,4) NOT NULL,
    "tauxSource" TEXT NOT NULL DEFAULT 'DEPART_A_CALIBRER',
    "tauxEchantillons" INTEGER NOT NULL DEFAULT 0,
    "equipeMin" INTEGER NOT NULL DEFAULT 1,
    "equipeOptimale" INTEGER NOT NULL DEFAULT 2,
    "heuresMinimum" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "prerequisCodes" TEXT[],
    "ordre" INTEGER NOT NULL,
    "tempsSechageH" DECIMAL(6,2),
    "meteoSensible" BOOLEAN NOT NULL DEFAULT false,
    "costCodeCategorie" TEXT NOT NULL DEFAULT 'MAIN_OEUVRE',
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTaskEquipment" (
    "id" TEXT NOT NULL,
    "workTaskId" TEXT NOT NULL,
    "equipmentTypeId" TEXT NOT NULL,
    "quantite" INTEGER NOT NULL DEFAULT 1,
    "pourcentageDuree" DECIMAL(5,2) NOT NULL DEFAULT 100,

    CONSTRAINT "WorkTaskEquipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EquipmentType" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "possede" BOOLEAN NOT NULL DEFAULT false,
    "tauxInterneJour" DECIMAL(10,2),
    "locationJour" DECIMAL(10,2),
    "locationSemaine" DECIMAL(10,2),
    "locationMois" DECIMAL(10,2),
    "loueurVendorId" TEXT,
    "fraisLivraisonLocation" DECIMAL(10,2),
    "transportableParOperatrice" BOOLEAN NOT NULL DEFAULT true,
    "petitOutil" BOOLEAN NOT NULL DEFAULT false,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EquipmentType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Material" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "categorie" TEXT NOT NULL,
    "unite" TEXT NOT NULL,
    "uniteAchat" TEXT NOT NULL,
    "incrementAchat" DECIMAL(14,4) NOT NULL DEFAULT 1,
    "poidsKgParUnite" DECIMAL(14,4),
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorPrice" (
    "id" TEXT NOT NULL,
    "materialId" TEXT NOT NULL,
    "vendorId" TEXT,
    "prixUnitaire" DECIMAL(14,4) NOT NULL,
    "valideDu" DATE NOT NULL,
    "valideAu" DATE,
    "source" TEXT NOT NULL,
    "rangSource" INTEGER NOT NULL,
    "productListingId" TEXT,
    "url" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorDeliveryRule" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "nom" TEXT NOT NULL DEFAULT 'Livraison',
    "fraisFixe" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "fraisParTonne" DECIMAL(10,2),
    "capaciteTonnes" DECIMAL(8,2),
    "gratuitAuDela" DECIMAL(10,2),
    "delaiJours" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorDeliveryRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assembly" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "typeSoumission" TEXT NOT NULL,
    "uniteMesure" TEXT NOT NULL,
    "parametres" JSONB NOT NULL,
    "description" TEXT,
    "etapesClient" TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Assembly_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssemblyLine" (
    "id" TEXT NOT NULL,
    "assemblyId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "quantiteFormule" TEXT NOT NULL,
    "perteFormule" TEXT,
    "condition" TEXT,
    "libelle" TEXT,
    "montantUnitaire" DECIMAL(14,2),
    "ordre" INTEGER NOT NULL,

    CONSTRAINT "AssemblyLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateFactor" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "choix" JSONB NOT NULL,
    "categoriesTaches" TEXT[],

    CONSTRAINT "EstimateFactor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateConstant" (
    "id" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "valeur" DECIMAL(14,6) NOT NULL,
    "unite" TEXT,
    "note" TEXT,

    CONSTRAINT "EstimateConstant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingPolicy" (
    "id" TEXT NOT NULL,
    "typeSoumission" TEXT NOT NULL,
    "tauxHoraireCout" DECIMAL(10,2) NOT NULL,
    "tauxHoraireVendu" DECIMAL(10,2),
    "repasParPersonneJour" DECIMAL(8,2) NOT NULL,
    "fraisFixesParJour" JSONB NOT NULL,
    "heuresParJour" DECIMAL(4,2) NOT NULL,
    "tailleEquipeMax" INTEGER NOT NULL DEFAULT 3,
    "markupMateriaux" DECIMAL(6,4) NOT NULL,
    "markupEquipement" DECIMAL(6,4) NOT NULL,
    "markupSousTraitance" DECIMAL(6,4) NOT NULL,
    "markupMainOeuvre" DECIMAL(6,4) NOT NULL,
    "fraisFixesAvecMarkup" BOOLEAN NOT NULL DEFAULT true,
    "margeBruteMinPct" DECIMAL(5,2) NOT NULL,
    "contingenceDefautPct" DECIMAL(5,2) NOT NULL,
    "mobilisationForfait" DECIMAL(10,2) NOT NULL,
    "prixMinimumProjet" DECIMAL(10,2) NOT NULL,
    "arrondi" DECIMAL(10,2) NOT NULL,
    "acomptePct" DECIMAL(5,2) NOT NULL,
    "rayonInclusKm" DECIMAL(8,2) NOT NULL DEFAULT 25,
    "coutKmCamion" DECIMAL(8,4) NOT NULL DEFAULT 0.75,
    "valideDu" DATE NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PricingPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Estimate" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT,
    "leadId" TEXT,
    "clientId" TEXT,
    "titre" TEXT NOT NULL,
    "typeSoumission" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "statut" TEXT NOT NULL DEFAULT 'BROUILLON',
    "ficheIds" TEXT[],
    "adresse" TEXT,
    "distanceKm" DECIMAL(8,2),
    "tempsTrajetMin" INTEGER,
    "facteurs" JSONB NOT NULL DEFAULT '{}',
    "contingencePct" DECIMAL(5,2),
    "pricingPolicyId" TEXT,
    "resultat" JSONB,
    "calculeLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Estimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateOption" (
    "id" TEXT NOT NULL,
    "estimateId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "titre" TEXT NOT NULL,
    "description" TEXT,
    "inclusDansForfait" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "EstimateOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateLine" (
    "id" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "assemblyCode" TEXT NOT NULL,
    "assemblyVersion" INTEGER NOT NULL,
    "mesures" JSONB NOT NULL,
    "sourceMesure" TEXT NOT NULL DEFAULT 'SAISIE',
    "sourceRef" TEXT,
    "facteursLigne" JSONB,
    "ajustements" JSONB,
    "ordre" INTEGER NOT NULL,

    CONSTRAINT "EstimateLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkTask_code_key" ON "WorkTask"("code");

-- CreateIndex
CREATE UNIQUE INDEX "WorkTaskEquipment_workTaskId_equipmentTypeId_key" ON "WorkTaskEquipment"("workTaskId", "equipmentTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentType_code_key" ON "EquipmentType"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Material_code_key" ON "Material"("code");

-- CreateIndex
CREATE INDEX "VendorPrice_materialId_vendorId_valideDu_idx" ON "VendorPrice"("materialId", "vendorId", "valideDu");

-- CreateIndex
CREATE UNIQUE INDEX "VendorDeliveryRule_vendorId_key" ON "VendorDeliveryRule"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "Assembly_code_version_key" ON "Assembly"("code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateFactor_code_key" ON "EstimateFactor"("code");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateConstant_cle_key" ON "EstimateConstant"("cle");

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_quoteId_key" ON "Estimate"("quoteId");

-- CreateIndex
CREATE INDEX "Estimate_leadId_idx" ON "Estimate"("leadId");

-- CreateIndex
CREATE INDEX "Estimate_clientId_idx" ON "Estimate"("clientId");

-- AddForeignKey
ALTER TABLE "ProductListing" ADD CONSTRAINT "ProductListing_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskEquipment" ADD CONSTRAINT "WorkTaskEquipment_workTaskId_fkey" FOREIGN KEY ("workTaskId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskEquipment" ADD CONSTRAINT "WorkTaskEquipment_equipmentTypeId_fkey" FOREIGN KEY ("equipmentTypeId") REFERENCES "EquipmentType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorPrice" ADD CONSTRAINT "VendorPrice_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorPrice" ADD CONSTRAINT "VendorPrice_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorDeliveryRule" ADD CONSTRAINT "VendorDeliveryRule_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssemblyLine" ADD CONSTRAINT "AssemblyLine_assemblyId_fkey" FOREIGN KEY ("assemblyId") REFERENCES "Assembly"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateOption" ADD CONSTRAINT "EstimateOption_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLine" ADD CONSTRAINT "EstimateLine_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "EstimateOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
