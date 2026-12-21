-- Ouvertures du lien de soumission par le client (ADDITIF seulement, aucune perte possible).
-- Retour : DROP TABLE "VueSoumission";

-- CreateTable
CREATE TABLE "VueSoumission" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "appareil" TEXT,
    "navigateur" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VueSoumission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VueSoumission_quoteId_idx" ON "VueSoumission"("quoteId");

-- CreateIndex
CREATE INDEX "VueSoumission_organizationId_idx" ON "VueSoumission"("organizationId");

-- AddForeignKey
ALTER TABLE "VueSoumission" ADD CONSTRAINT "VueSoumission_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VueSoumission" ADD CONSTRAINT "VueSoumission_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Nouvelle table à organizationId : politique org_isolation posée (T7.8).
SELECT public.rls_appliquer_organisation();
