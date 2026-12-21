-- AlterTable
ALTER TABLE "FiniCatalogue" ADD COLUMN     "refFabricant" JSONB;

-- CreateTable
CREATE TABLE "FabricantArmoires" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "courrielSoumission" TEXT NOT NULL,
    "gabaritPresentation" TEXT NOT NULL,
    "enteteDefaut" JSONB NOT NULL,
    "referentiel" JSONB,
    "correspondance" JSONB,
    "livraisonDefaut" TEXT NOT NULL DEFAULT 'OPERATRICE',
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FabricantArmoires_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FabricantModule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fabricantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "categorie" TEXT NOT NULL,
    "largeurMin" DOUBLE PRECISION,
    "largeurMax" DOUBLE PRECISION,
    "hauteurMin" DOUBLE PRECISION,
    "hauteurMax" DOUBLE PRECISION,
    "profondeurMin" DOUBLE PRECISION,
    "profondeurMax" DOUBLE PRECISION,
    "pageSpecBook" INTEGER,
    "notes" TEXT[],
    "valide" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FabricantModule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FabricantAccessoire" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fabricantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "famille" TEXT NOT NULL,
    "pageSpecBook" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FabricantAccessoire_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemandeFabricant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fabricantId" TEXT NOT NULL,
    "estimateId" TEXT,
    "configurateurId" TEXT NOT NULL,
    "configurateurVersion" INTEGER NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'SOUMISSION',
    "reference" TEXT NOT NULL,
    "entete" JSONB NOT NULL,
    "lignes" JSONB NOT NULL,
    "accessoires" JSONB NOT NULL,
    "avertissements" JSONB NOT NULL,
    "pieces" JSONB,
    "statut" TEXT NOT NULL DEFAULT 'BROUILLON',
    "envoyeeLe" TIMESTAMP(3),
    "soumissionFabricantNo" TEXT,
    "prixRecu" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DemandeFabricant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FabricantArmoires_organizationId_idx" ON "FabricantArmoires"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "FabricantArmoires_organizationId_cle_key" ON "FabricantArmoires"("organizationId", "cle");

-- CreateIndex
CREATE INDEX "FabricantModule_organizationId_idx" ON "FabricantModule"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "FabricantModule_fabricantId_code_key" ON "FabricantModule"("fabricantId", "code");

-- CreateIndex
CREATE INDEX "FabricantAccessoire_organizationId_idx" ON "FabricantAccessoire"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "FabricantAccessoire_fabricantId_code_key" ON "FabricantAccessoire"("fabricantId", "code");

-- CreateIndex
CREATE INDEX "DemandeFabricant_organizationId_idx" ON "DemandeFabricant"("organizationId");

-- CreateIndex
CREATE INDEX "DemandeFabricant_configurateurId_idx" ON "DemandeFabricant"("configurateurId");

-- CreateIndex
CREATE INDEX "DemandeFabricant_estimateId_idx" ON "DemandeFabricant"("estimateId");

-- AddForeignKey
ALTER TABLE "FabricantArmoires" ADD CONSTRAINT "FabricantArmoires_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FabricantArmoires" ADD CONSTRAINT "FabricantArmoires_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FabricantModule" ADD CONSTRAINT "FabricantModule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FabricantModule" ADD CONSTRAINT "FabricantModule_fabricantId_fkey" FOREIGN KEY ("fabricantId") REFERENCES "FabricantArmoires"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FabricantAccessoire" ADD CONSTRAINT "FabricantAccessoire_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FabricantAccessoire" ADD CONSTRAINT "FabricantAccessoire_fabricantId_fkey" FOREIGN KEY ("fabricantId") REFERENCES "FabricantArmoires"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemandeFabricant" ADD CONSTRAINT "DemandeFabricant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemandeFabricant" ADD CONSTRAINT "DemandeFabricant_fabricantId_fkey" FOREIGN KEY ("fabricantId") REFERENCES "FabricantArmoires"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RLS (T7.8) : les nouvelles tables d'organisation reçoivent leur politique.
SELECT public.rls_appliquer_organisation();
