-- Vague 22 (L6-07) : un seul échéancier de facturation par projet. Migration ADDITIVE : la facture d'un versement, d'un
-- avenant facturé à part ou de la libération de la retenue est liée par champs (le texte « Versement r de n… » reste le
-- libellé client et le repli des factures plus anciennes) ; retenue de garantie par projet, 0 % par défaut (aucun
-- changement pour les projets actuels). Aucune donnée existante modifiée. Retour :
--   DROP INDEX "Invoice_changeOrderId_idx";
--   ALTER TABLE "Invoice" DROP COLUMN "versementQuoteId", DROP COLUMN "versementRang", DROP COLUMN "changeOrderId";
--   ALTER TABLE "Project" DROP COLUMN "retenuePct";

-- AlterTable
ALTER TABLE "Project" ADD COLUMN "retenuePct" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN "versementQuoteId" TEXT,
ADD COLUMN "versementRang" INTEGER,
ADD COLUMN "changeOrderId" TEXT;

-- CreateIndex
CREATE INDEX "Invoice_changeOrderId_idx" ON "Invoice"("changeOrderId");
