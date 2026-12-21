-- AlterTable
ALTER TABLE "ConfigurateurChoix" ADD COLUMN     "galerieDocumentIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ConfigurateurNote" ADD COLUMN     "choixId" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'EQUIPE';

-- CreateIndex
CREATE INDEX "ConfigurateurNote_choixId_idx" ON "ConfigurateurNote"("choixId");

-- AddForeignKey
ALTER TABLE "ConfigurateurNote" ADD CONSTRAINT "ConfigurateurNote_choixId_fkey" FOREIGN KEY ("choixId") REFERENCES "ConfigurateurChoix"("id") ON DELETE SET NULL ON UPDATE CASCADE;

