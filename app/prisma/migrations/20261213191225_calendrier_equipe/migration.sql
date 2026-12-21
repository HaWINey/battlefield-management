-- AlterTable
ALTER TABLE "AvailabilityRule" ADD COLUMN     "userId" TEXT;

-- CreateTable
CREATE TABLE "EvenementAgenda" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'INDISPONIBLE',
    "debut" TIMESTAMP(3) NOT NULL,
    "fin" TIMESTAMP(3) NOT NULL,
    "journeeEntiere" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "adresse" TEXT,
    "couleur" TEXT,
    "visibilite" TEXT NOT NULL DEFAULT 'EQUIPE',
    "bloqueDispos" BOOLEAN NOT NULL DEFAULT true,
    "recFreq" TEXT,
    "recJours" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "recFin" TIMESTAMP(3),
    "exceptions" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[],
    "createurId" TEXT,
    "leadId" TEXT,
    "clientId" TEXT,
    "projectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvenementAgenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvenementParticipant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "evenementId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "vuAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvenementParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EvenementAgenda_organizationId_idx" ON "EvenementAgenda"("organizationId");

-- CreateIndex
CREATE INDEX "EvenementAgenda_debut_idx" ON "EvenementAgenda"("debut");

-- CreateIndex
CREATE INDEX "EvenementAgenda_recFreq_idx" ON "EvenementAgenda"("recFreq");

-- CreateIndex
CREATE INDEX "EvenementParticipant_organizationId_idx" ON "EvenementParticipant"("organizationId");

-- CreateIndex
CREATE INDEX "EvenementParticipant_userId_idx" ON "EvenementParticipant"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EvenementParticipant_evenementId_userId_key" ON "EvenementParticipant"("evenementId", "userId");

-- CreateIndex
CREATE INDEX "AvailabilityRule_userId_idx" ON "AvailabilityRule"("userId");

-- AddForeignKey
ALTER TABLE "AvailabilityRule" ADD CONSTRAINT "AvailabilityRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementAgenda" ADD CONSTRAINT "EvenementAgenda_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementAgenda" ADD CONSTRAINT "EvenementAgenda_createurId_fkey" FOREIGN KEY ("createurId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementAgenda" ADD CONSTRAINT "EvenementAgenda_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementAgenda" ADD CONSTRAINT "EvenementAgenda_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementAgenda" ADD CONSTRAINT "EvenementAgenda_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementParticipant" ADD CONSTRAINT "EvenementParticipant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementParticipant" ADD CONSTRAINT "EvenementParticipant_evenementId_fkey" FOREIGN KEY ("evenementId") REFERENCES "EvenementAgenda"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementParticipant" ADD CONSTRAINT "EvenementParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : les nouvelles tables d'organisation reçoivent leur politique.
SELECT public.rls_appliquer_organisation();
