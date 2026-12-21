-- Vague 22 (L9-10, L9-09) : conditions du début des travaux d'un projet (Info-Excavation, permis, sols contaminés) et
-- billets de transport / de pesée. Migration ADDITIVE (deux tables nouvelles, aucune ligne créée pour les projets
-- existants). Retour :
--   DROP TABLE "BilletTransport";
--   DROP TABLE "ConditionDebut";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261222130000_conditions_billets';

-- CreateTable
CREATE TABLE "ConditionDebut" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "libelle" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'A_FAIRE',
    "numero" TEXT,
    "obtenueLe" DATE,
    "valideJusquau" DATE,
    "organisme" TEXT,
    "note" TEXT,
    "documentId" TEXT,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConditionDebut_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BilletTransport" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "numero" TEXT,
    "vendorId" TEXT,
    "materiau" TEXT,
    "tonnes" DECIMAL(10,3),
    "m3" DECIMAL(10,3),
    "provenance" TEXT,
    "destination" TEXT,
    "sens" TEXT NOT NULL DEFAULT 'ENTRANT',
    "bordereauTraces" TEXT,
    "documentId" TEXT,
    "recuScanId" TEXT,
    "billId" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'A_CONFIRMER',
    "lecture" JSONB,
    "note" TEXT,
    "saisiParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BilletTransport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConditionDebut_organizationId_projectId_idx" ON "ConditionDebut"("organizationId", "projectId");

-- CreateIndex
CREATE INDEX "BilletTransport_organizationId_projectId_date_idx" ON "BilletTransport"("organizationId", "projectId", "date");

-- CreateIndex
CREATE INDEX "BilletTransport_organizationId_vendorId_statut_idx" ON "BilletTransport"("organizationId", "vendorId", "statut");

-- AddForeignKey
ALTER TABLE "ConditionDebut" ADD CONSTRAINT "ConditionDebut_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConditionDebut" ADD CONSTRAINT "ConditionDebut_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BilletTransport" ADD CONSTRAINT "BilletTransport_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BilletTransport" ADD CONSTRAINT "BilletTransport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : politique org_isolation sur les nouvelles tables d'organisation.
SELECT public.rls_appliquer_organisation();
