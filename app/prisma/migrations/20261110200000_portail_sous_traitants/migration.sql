-- CreateEnum
CREATE TYPE "StatutDeclaration" AS ENUM ('EN_ATTENTE', 'APPROUVEE', 'REFUSEE');

-- CreateEnum
CREATE TYPE "TypeConformite" AS ENUM ('RBQ', 'CNESST', 'ASSURANCE');

-- CreateEnum
CREATE TYPE "StatutConformite" AS ENUM ('A_VERIFIER', 'VALIDE', 'REFUSE');

-- CreateEnum
CREATE TYPE "StatutSignalement" AS ENUM ('OUVERT', 'RESOLU');

-- AlterEnum
ALTER TYPE "AuditEntity" ADD VALUE 'PORTAIL_SOUS_TRAITANT';

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'SOUS_TRAITANT';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "sousTraitantId" TEXT;

-- AlterTable
ALTER TABLE "Folder" ADD COLUMN     "sousTraitantId" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "dossierSousTraitantsId" TEXT;

-- AlterTable
ALTER TABLE "ScheduleTask" ADD COLUMN     "sousTraitantId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "sousTraitantId" TEXT;

-- CreateTable
CREATE TABLE "AttributionSousTraitant" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sousTraitantId" TEXT NOT NULL,
    "debutAcces" TIMESTAMP(3) NOT NULL,
    "finAcces" TIMESTAMP(3),
    "motifNonConforme" TEXT,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retireLe" TIMESTAMP(3),
    "retireParId" TEXT,

    CONSTRAINT "AttributionSousTraitant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeclarationAvancement" (
    "id" TEXT NOT NULL,
    "scheduleTaskId" TEXT NOT NULL,
    "sousTraitantId" TEXT NOT NULL,
    "auteurId" TEXT,
    "progression" INTEGER NOT NULL,
    "terminee" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "statut" "StatutDeclaration" NOT NULL DEFAULT 'EN_ATTENTE',
    "decideParId" TEXT,
    "decideLe" TIMESTAMP(3),
    "motifRefus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeclarationAvancement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JetonActivation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "expireLe" TIMESTAMP(3) NOT NULL,
    "utiliseLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JetonActivation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConformiteSousTraitant" (
    "id" TEXT NOT NULL,
    "sousTraitantId" TEXT NOT NULL,
    "type" "TypeConformite" NOT NULL,
    "numero" TEXT,
    "assureur" TEXT,
    "montantCouverture" DECIMAL(14,2),
    "expireLe" TIMESTAMP(3),
    "documentId" TEXT,
    "statut" "StatutConformite" NOT NULL DEFAULT 'A_VERIFIER',
    "soumisParId" TEXT,
    "verifieParId" TEXT,
    "verifieLe" TIMESTAMP(3),
    "motifRefus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConformiteSousTraitant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SignalementChantier" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sousTraitantId" TEXT NOT NULL,
    "auteurId" TEXT,
    "titre" TEXT NOT NULL,
    "statut" "StatutSignalement" NOT NULL DEFAULT 'OUVERT',
    "resoluLe" TIMESTAMP(3),
    "resoluParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignalementChantier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SignalementMessage" (
    "id" TEXT NOT NULL,
    "signalementId" TEXT NOT NULL,
    "auteurId" TEXT,
    "deOperatrice" BOOLEAN NOT NULL,
    "texte" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignalementMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AttributionSousTraitant_projectId_idx" ON "AttributionSousTraitant"("projectId");

-- CreateIndex
CREATE INDEX "AttributionSousTraitant_sousTraitantId_idx" ON "AttributionSousTraitant"("sousTraitantId");

-- CreateIndex
CREATE INDEX "DeclarationAvancement_scheduleTaskId_idx" ON "DeclarationAvancement"("scheduleTaskId");

-- CreateIndex
CREATE INDEX "DeclarationAvancement_sousTraitantId_statut_idx" ON "DeclarationAvancement"("sousTraitantId", "statut");

-- CreateIndex
CREATE UNIQUE INDEX "JetonActivation_empreinte_key" ON "JetonActivation"("empreinte");

-- CreateIndex
CREATE INDEX "JetonActivation_userId_idx" ON "JetonActivation"("userId");

-- CreateIndex
CREATE INDEX "ConformiteSousTraitant_sousTraitantId_type_idx" ON "ConformiteSousTraitant"("sousTraitantId", "type");

-- CreateIndex
CREATE INDEX "SignalementChantier_projectId_idx" ON "SignalementChantier"("projectId");

-- CreateIndex
CREATE INDEX "SignalementChantier_sousTraitantId_idx" ON "SignalementChantier"("sousTraitantId");

-- CreateIndex
CREATE INDEX "SignalementMessage_signalementId_idx" ON "SignalementMessage"("signalementId");

-- CreateIndex
CREATE INDEX "Document_sousTraitantId_idx" ON "Document"("sousTraitantId");

-- CreateIndex
CREATE INDEX "Folder_sousTraitantId_idx" ON "Folder"("sousTraitantId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_dossierSousTraitantsId_key" ON "Project"("dossierSousTraitantsId");

-- CreateIndex
CREATE INDEX "ScheduleTask_sousTraitantId_idx" ON "ScheduleTask"("sousTraitantId");

-- CreateIndex
CREATE INDEX "User_sousTraitantId_idx" ON "User"("sousTraitantId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_dossierSousTraitantsId_fkey" FOREIGN KEY ("dossierSousTraitantsId") REFERENCES "Folder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleTask" ADD CONSTRAINT "ScheduleTask_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttributionSousTraitant" ADD CONSTRAINT "AttributionSousTraitant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttributionSousTraitant" ADD CONSTRAINT "AttributionSousTraitant_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttributionSousTraitant" ADD CONSTRAINT "AttributionSousTraitant_creeParId_fkey" FOREIGN KEY ("creeParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttributionSousTraitant" ADD CONSTRAINT "AttributionSousTraitant_retireParId_fkey" FOREIGN KEY ("retireParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeclarationAvancement" ADD CONSTRAINT "DeclarationAvancement_scheduleTaskId_fkey" FOREIGN KEY ("scheduleTaskId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeclarationAvancement" ADD CONSTRAINT "DeclarationAvancement_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeclarationAvancement" ADD CONSTRAINT "DeclarationAvancement_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeclarationAvancement" ADD CONSTRAINT "DeclarationAvancement_decideParId_fkey" FOREIGN KEY ("decideParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JetonActivation" ADD CONSTRAINT "JetonActivation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConformiteSousTraitant" ADD CONSTRAINT "ConformiteSousTraitant_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConformiteSousTraitant" ADD CONSTRAINT "ConformiteSousTraitant_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConformiteSousTraitant" ADD CONSTRAINT "ConformiteSousTraitant_soumisParId_fkey" FOREIGN KEY ("soumisParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConformiteSousTraitant" ADD CONSTRAINT "ConformiteSousTraitant_verifieParId_fkey" FOREIGN KEY ("verifieParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignalementChantier" ADD CONSTRAINT "SignalementChantier_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignalementChantier" ADD CONSTRAINT "SignalementChantier_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignalementChantier" ADD CONSTRAINT "SignalementChantier_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignalementChantier" ADD CONSTRAINT "SignalementChantier_resoluParId_fkey" FOREIGN KEY ("resoluParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignalementMessage" ADD CONSTRAINT "SignalementMessage_signalementId_fkey" FOREIGN KEY ("signalementId") REFERENCES "SignalementChantier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignalementMessage" ADD CONSTRAINT "SignalementMessage_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
