-- Module 13 R11 / étape 7 lot 2 (reste) : liens produit du catalogue commun ↔ matériau PAR ORGANISATION.
-- Migration ADDITIVE : la colonne "ProductListing"."materialId" (et "facteurConversion") n'est NI modifiée NI supprimée ;
-- elle n'est plus lue par le code (à retirer plus tard, DECISIONS.md). Les liens existants (tous de Exemple) sont COPIÉS,
-- chacun dans l'organisation de son matériau, avec le même facteur. Id déterministe ('mpl_' || id du produit) : rejouable.
-- Retour : migrations-manuelles/2026-11-17-catalogue-retour.sql.

-- CreateTable
CREATE TABLE "MaterialProductLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "materialId" TEXT NOT NULL,
    "productListingId" TEXT NOT NULL,
    "facteurConversion" DECIMAL(14,6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialProductLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialProductLink_materialId_idx" ON "MaterialProductLink"("materialId");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialProductLink_organizationId_productListingId_key" ON "MaterialProductLink"("organizationId", "productListingId");

-- AddForeignKey
ALTER TABLE "MaterialProductLink" ADD CONSTRAINT "MaterialProductLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialProductLink" ADD CONSTRAINT "MaterialProductLink_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialProductLink" ADD CONSTRAINT "MaterialProductLink_productListingId_fkey" FOREIGN KEY ("productListingId") REFERENCES "ProductListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Données : copie des liens existants (ProductListing.materialId), organisation = celle du matériau.
INSERT INTO "MaterialProductLink" ("id", "organizationId", "materialId", "productListingId", "facteurConversion", "createdAt", "updatedAt")
SELECT 'mpl_' || pl."id", m."organizationId", pl."materialId", pl."id", pl."facteurConversion", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "ProductListing" pl
JOIN "Material" m ON m."id" = pl."materialId"
WHERE pl."materialId" IS NOT NULL
ON CONFLICT DO NOTHING;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit la politique org_isolation.
SELECT public.rls_appliquer_organisation();
