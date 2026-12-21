-- AlterTable
ALTER TABLE "DemandePrixProjet" ADD COLUMN     "configVersion" INTEGER,
ADD COLUMN     "configurateurId" TEXT,
ADD COLUMN     "lien3dRevoqueLe" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ConfigurateurSignature" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "configurateurId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "projectId" TEXT,
    "version" INTEGER NOT NULL,
    "choixId" TEXT,
    "choix" JSONB NOT NULL,
    "recapitulatif" TEXT NOT NULL,
    "imageDocumentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "planDocumentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfigurateurSignature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConfigurateurSignature_quoteId_key" ON "ConfigurateurSignature"("quoteId");

-- CreateIndex
CREATE INDEX "ConfigurateurSignature_configurateurId_idx" ON "ConfigurateurSignature"("configurateurId");

-- CreateIndex
CREATE INDEX "ConfigurateurSignature_projectId_idx" ON "ConfigurateurSignature"("projectId");

-- CreateIndex
CREATE INDEX "ConfigurateurSignature_organizationId_idx" ON "ConfigurateurSignature"("organizationId");

-- AddForeignKey
ALTER TABLE "ConfigurateurSignature" ADD CONSTRAINT "ConfigurateurSignature_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurSignature" ADD CONSTRAINT "ConfigurateurSignature_configurateurId_fkey" FOREIGN KEY ("configurateurId") REFERENCES "Configurateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : politiques d'organisation sur la nouvelle table
SELECT public.rls_appliquer_organisation();
