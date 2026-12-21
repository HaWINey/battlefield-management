-- AlterEnum
ALTER TYPE "AuditEntity" ADD VALUE 'FOURNISSEUR';

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "googlePlaceId" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "siteWeb" TEXT,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "typeFournisseur" TEXT,
ADD COLUMN     "ville" TEXT;

-- CreateTable
CREATE TABLE "ProductListing" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "nomProduit" TEXT NOT NULL,
    "marque" TEXT,
    "categorie" TEXT,
    "url" TEXT,
    "imageUrl" TEXT,
    "prix" DECIMAL(14,4),
    "prixRegulier" DECIMAL(14,4),
    "enSpecial" BOOLEAN NOT NULL DEFAULT false,
    "disponible" BOOLEAN,
    "uniteVente" TEXT,
    "source" TEXT NOT NULL DEFAULT 'WEB_PUBLIC',
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "recupereLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductListing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductListing_categorie_idx" ON "ProductListing"("categorie");

-- CreateIndex
CREATE INDEX "ProductListing_recupereLe_idx" ON "ProductListing"("recupereLe");

-- CreateIndex
CREATE UNIQUE INDEX "ProductListing_vendorId_sku_key" ON "ProductListing"("vendorId", "sku");

-- AddForeignKey
ALTER TABLE "ProductListing" ADD CONSTRAINT "ProductListing_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
