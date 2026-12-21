-- Infolettre hebdo (additive)
ALTER TABLE "Client" ADD COLUMN "infolettreOptOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Referrer" ADD COLUMN "infolettreOptOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SousTraitant" ADD COLUMN "infolettreOptOut" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "InfolettreStatut" AS ENUM ('PRETE', 'BLOQUEE', 'ENVOYEE');

CREATE TABLE "Infolettre" (
    "id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "envoiAt" TIMESTAMP(3) NOT NULL,
    "statut" "InfolettreStatut" NOT NULL DEFAULT 'PRETE',
    "contenu" JSONB NOT NULL,
    "problemes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "raisonBlocage" TEXT,
    "bloqueeAt" TIMESTAMP(3),
    "envoyeeAt" TIMESTAMP(3),
    "campagneIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Infolettre_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Infolettre_numero_key" ON "Infolettre"("numero");
