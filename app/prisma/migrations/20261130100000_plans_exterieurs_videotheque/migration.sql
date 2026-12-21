-- 2026-11-30 : types de plans EXTÉRIEURS (TypePiece + 4 valeurs), vidéothèque (table EnvoiVideo, VueVideoRencontre.envoiVideoId).
-- ADDITIVE. Retour : (notes internes)
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TypePiece" ADD VALUE 'TERRASSE';
ALTER TYPE "TypePiece" ADD VALUE 'TERRAIN';
ALTER TYPE "TypePiece" ADD VALUE 'STATIONNEMENT';
ALTER TYPE "TypePiece" ADD VALUE 'AMENAGEMENT_PAYSAGER';

-- AlterTable
ALTER TABLE "VueVideoRencontre" ADD COLUMN     "envoiVideoId" TEXT;

-- CreateTable
CREATE TABLE "EnvoiVideo" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "moment" TEXT NOT NULL,
    "typeProjet" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "documentId" TEXT,
    "posterId" TEXT,
    "url" TEXT,
    "leadId" TEXT,
    "projectId" TEXT,
    "appointmentId" TEXT,
    "canal" TEXT NOT NULL,
    "destinataire" TEXT,
    "origine" TEXT NOT NULL,
    "cleAuto" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'EN_COURS',
    "erreur" TEXT,
    "envoyeParId" TEXT,
    "envoyeLe" TIMESTAMP(3),
    "vues" INTEGER NOT NULL DEFAULT 0,
    "progression" INTEGER NOT NULL DEFAULT 0,
    "derniereVueLe" TIMESTAMP(3),
    "appareil" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EnvoiVideo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EnvoiVideo_organizationId_idx" ON "EnvoiVideo"("organizationId");

-- CreateIndex
CREATE INDEX "EnvoiVideo_leadId_idx" ON "EnvoiVideo"("leadId");

-- CreateIndex
CREATE INDEX "EnvoiVideo_projectId_idx" ON "EnvoiVideo"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "EnvoiVideo_organizationId_cleAuto_key" ON "EnvoiVideo"("organizationId", "cleAuto");

-- AddForeignKey
ALTER TABLE "EnvoiVideo" ADD CONSTRAINT "EnvoiVideo_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

SELECT public.rls_appliquer_organisation();
