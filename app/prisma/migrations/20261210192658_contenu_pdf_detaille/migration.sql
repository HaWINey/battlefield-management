-- AlterTable
ALTER TABLE "Estimate" ADD COLUMN     "contenuPdf" JSONB;

-- AlterTable
ALTER TABLE "EstimateOption" ADD COLUMN     "contenuPdf" JSONB;

-- CreateTable
CREATE TABLE "BlocMateriaux" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "intro" TEXT,
    "tableaux" JSONB NOT NULL DEFAULT '[]',
    "conseils" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlocMateriaux_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BlocMateriaux_organizationId_idx" ON "BlocMateriaux"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "BlocMateriaux_organizationId_titre_key" ON "BlocMateriaux"("organizationId", "titre");

-- AddForeignKey
ALTER TABLE "BlocMateriaux" ADD CONSTRAINT "BlocMateriaux_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
