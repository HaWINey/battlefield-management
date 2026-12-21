-- Suivi de l'infolettre (additive)
ALTER TABLE "Client" ADD COLUMN "infolettreOptOutAt" TIMESTAMP(3);
ALTER TABLE "Referrer" ADD COLUMN "infolettreOptOutAt" TIMESTAMP(3);
ALTER TABLE "SousTraitant" ADD COLUMN "infolettreOptOutAt" TIMESTAMP(3);
ALTER TABLE "CampagneDestinataire" ADD COLUMN "ouvertAt" TIMESTAMP(3);
ALTER TABLE "CampagneDestinataire" ADD COLUMN "nbOuvertures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CampagneDestinataire" ADD COLUMN "clicAt" TIMESTAMP(3);
ALTER TABLE "CampagneDestinataire" ADD COLUMN "nbClics" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "CampagneEvenement" (
    "id" TEXT NOT NULL,
    "campagneId" TEXT NOT NULL,
    "destinataireId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "url" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CampagneEvenement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CampagneEvenement_campagneId_type_idx" ON "CampagneEvenement"("campagneId", "type");
CREATE INDEX "CampagneEvenement_destinataireId_idx" ON "CampagneEvenement"("destinataireId");
