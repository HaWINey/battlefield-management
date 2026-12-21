-- CreateEnum
CREATE TYPE "StatutActionEnAttente" AS ENUM ('EN_ATTENTE', 'APPROUVEE', 'REFUSEE', 'ECHOUEE', 'EXPIREE');

-- CreateTable
CREATE TABLE "ActionEnAttente" (
    "id" TEXT NOT NULL,
    "outil" TEXT NOT NULL,
    "arguments" JSONB NOT NULL,
    "canal" TEXT NOT NULL,
    "creeeParId" TEXT,
    "creeeParNom" TEXT NOT NULL,
    "statut" "StatutActionEnAttente" NOT NULL DEFAULT 'EN_ATTENTE',
    "resultat" JSONB,
    "erreur" TEXT,
    "decideeParId" TEXT,
    "decideeParNom" TEXT,
    "decideeLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActionEnAttente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ActionEnAttente_statut_createdAt_idx" ON "ActionEnAttente"("statut", "createdAt");

