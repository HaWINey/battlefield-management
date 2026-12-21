-- AlterTable
ALTER TABLE "SousTraitant" ADD COLUMN     "appelPrevuAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "SousTraitant_appelPrevuAt_idx" ON "SousTraitant"("appelPrevuAt");
