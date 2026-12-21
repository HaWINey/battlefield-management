-- CreateTable
CREATE TABLE "SupplierPriceRequest" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "estimateId" TEXT,
    "courriel" TEXT NOT NULL,
    "articles" JSONB NOT NULL,
    "adresseLivraison" TEXT,
    "dateSouhaitee" DATE,
    "message" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'ENVOYEE',
    "envoyeeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reponduLe" TIMESTAMP(3),
    "reponse" JSONB,
    "fichier" TEXT,
    "fichierNom" TEXT,
    "envoyePar" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierPriceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupplierPriceRequest_vendorId_idx" ON "SupplierPriceRequest"("vendorId");

-- CreateIndex
CREATE INDEX "SupplierPriceRequest_estimateId_idx" ON "SupplierPriceRequest"("estimateId");

-- AddForeignKey
ALTER TABLE "SupplierPriceRequest" ADD CONSTRAINT "SupplierPriceRequest_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
