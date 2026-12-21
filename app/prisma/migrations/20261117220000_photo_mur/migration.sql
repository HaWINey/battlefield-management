-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "murId" TEXT;

-- CreateIndex
CREATE INDEX "Document_murId_idx" ON "Document"("murId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_murId_fkey" FOREIGN KEY ("murId") REFERENCES "MurPiece"("id") ON DELETE SET NULL ON UPDATE CASCADE;
