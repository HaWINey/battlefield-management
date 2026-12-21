-- AlterTable
ALTER TABLE "PlancheMateriaux" ADD COLUMN     "projectId" TEXT;

-- CreateIndex
CREATE INDEX "PlancheMateriaux_projectId_idx" ON "PlancheMateriaux"("projectId");

-- AddForeignKey
ALTER TABLE "PlancheMateriaux" ADD CONSTRAINT "PlancheMateriaux_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
