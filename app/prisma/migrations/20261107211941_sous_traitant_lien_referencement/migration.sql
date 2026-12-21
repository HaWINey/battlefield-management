-- AlterTable
ALTER TABLE "SousTraitant" ADD COLUMN     "googlePlaceId" TEXT,
ADD COLUMN     "referrerId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "SousTraitant_referrerId_key" ON "SousTraitant"("referrerId");

-- CreateIndex
CREATE INDEX "SousTraitant_googlePlaceId_idx" ON "SousTraitant"("googlePlaceId");

-- AddForeignKey
ALTER TABLE "SousTraitant" ADD CONSTRAINT "SousTraitant_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "Referrer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
