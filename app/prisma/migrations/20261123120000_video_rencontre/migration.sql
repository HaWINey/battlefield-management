-- Plan 21 : lectures de la vidéo « Préparer notre première rencontre » (ADDITIF seulement, aucune perte possible).
-- Retour : DROP TABLE "VueVideoRencontre";

-- CreateTable
CREATE TABLE "VueVideoRencontre" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "progression" INTEGER NOT NULL DEFAULT 0,
    "appareil" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VueVideoRencontre_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VueVideoRencontre_leadId_idx" ON "VueVideoRencontre"("leadId");

-- CreateIndex
CREATE INDEX "VueVideoRencontre_organizationId_idx" ON "VueVideoRencontre"("organizationId");

-- AddForeignKey
ALTER TABLE "VueVideoRencontre" ADD CONSTRAINT "VueVideoRencontre_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VueVideoRencontre" ADD CONSTRAINT "VueVideoRencontre_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Nouvelle table à organizationId : politique org_isolation posée (T7.8).
SELECT public.rls_appliquer_organisation();
