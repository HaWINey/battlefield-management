-- Module 13 R15 / R17 / R26 : cycle de vie d'une entreprise (suspension, fermeture, export) et rétroaction.
-- ADDITIVE : colonnes nullables sur Organization, deux tables neuves. Aucune donnée existante modifiée.

-- CreateEnum
CREATE TYPE "StatutExport" AS ENUM ('EN_ATTENTE', 'EN_COURS', 'PRET', 'ECHEC', 'EXPIRE');

-- CreateEnum
CREATE TYPE "StatutFeedback" AS ENUM ('NOUVEAU', 'EN_COURS', 'RESOLU', 'FERME');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "fermeeLe" TIMESTAMP(3),
ADD COLUMN     "motifSuspension" TEXT,
ADD COLUMN     "statutAvantSuspension" "StatutOrganisation",
ADD COLUMN     "suppressionPrevueLe" TIMESTAMP(3),
ADD COLUMN     "suspendueLe" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ExportOrganisation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "statut" "StatutExport" NOT NULL DEFAULT 'EN_ATTENTE',
    "demandeParId" TEXT NOT NULL,
    "demandeParNom" TEXT NOT NULL,
    "motif" TEXT,
    "cle" TEXT,
    "taille" BIGINT,
    "nbTables" INTEGER,
    "nbLignes" INTEGER,
    "nbFichiers" INTEGER,
    "erreur" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "termineLe" TIMESTAMP(3),
    "expireLe" TIMESTAMP(3),

    CONSTRAINT "ExportOrganisation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userNom" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "captureCle" TEXT,
    "captureNom" TEXT,
    "captureType" TEXT,
    "statut" "StatutFeedback" NOT NULL DEFAULT 'NOUVEAU',
    "traiteParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExportOrganisation_organizationId_createdAt_idx" ON "ExportOrganisation"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Feedback_organizationId_createdAt_idx" ON "Feedback"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Feedback_statut_idx" ON "Feedback"("statut");

-- AddForeignKey
ALTER TABLE "ExportOrganisation" ADD CONSTRAINT "ExportOrganisation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : les deux nouvelles tables d'organisation reçoivent la politique org_isolation.
SELECT public.rls_appliquer_organisation();
