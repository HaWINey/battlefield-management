-- AlterTable
ALTER TABLE "SousTraitant" ADD COLUMN     "demandePrixAt" TIMESTAMP(3),
ADD COLUMN     "derniereReponseAt" TIMESTAMP(3),
ADD COLUMN     "descriptionService" TEXT,
ADD COLUMN     "formulairePrixAt" TIMESTAMP(3),
ADD COLUMN     "gamme" TEXT;

-- CreateTable
CREATE TABLE "SousTraitantMessage" (
    "id" TEXT NOT NULL,
    "sousTraitantId" TEXT NOT NULL,
    "sens" TEXT NOT NULL,
    "sujet" TEXT,
    "corps" TEXT NOT NULL,
    "piecesJointes" JSONB,
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SousTraitantMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrixSousTraitant" (
    "id" TEXT NOT NULL,
    "sousTraitantId" TEXT NOT NULL,
    "cle" TEXT,
    "libelle" TEXT NOT NULL,
    "unite" TEXT NOT NULL,
    "prix" DECIMAL(12,2),
    "prixMin" DECIMAL(12,2),
    "prixMax" DECIMAL(12,2),
    "note" TEXT,
    "source" TEXT NOT NULL,
    "messageId" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'A_VALIDER',
    "prefere" BOOLEAN NOT NULL DEFAULT false,
    "valideAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrixSousTraitant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SousTraitantMessage_providerId_key" ON "SousTraitantMessage"("providerId");

-- CreateIndex
CREATE INDEX "SousTraitantMessage_sousTraitantId_createdAt_idx" ON "SousTraitantMessage"("sousTraitantId", "createdAt");

-- CreateIndex
CREATE INDEX "PrixSousTraitant_sousTraitantId_idx" ON "PrixSousTraitant"("sousTraitantId");

-- CreateIndex
CREATE INDEX "PrixSousTraitant_cle_statut_idx" ON "PrixSousTraitant"("cle", "statut");

-- AddForeignKey
ALTER TABLE "SousTraitantMessage" ADD CONSTRAINT "SousTraitantMessage_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrixSousTraitant" ADD CONSTRAINT "PrixSousTraitant_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
