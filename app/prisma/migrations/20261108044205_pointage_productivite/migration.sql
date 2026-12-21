-- AlterTable
ALTER TABLE "ScheduleTask" ADD COLUMN     "facteursRencontres" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "heuresPrevues" DECIMAL(10,2),
ADD COLUMN     "quantitePrevue" DECIMAL(12,4),
ADD COLUMN     "quantiteRealisee" DECIMAL(12,4),
ADD COLUMN     "termineeLe" TIMESTAMP(3),
ADD COLUMN     "unite" TEXT,
ADD COLUMN     "workTaskCode" TEXT;

-- CreateTable
CREATE TABLE "TaskProductivityObservation" (
    "id" TEXT NOT NULL,
    "workTaskCode" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scheduleTaskId" TEXT NOT NULL,
    "quantite" DECIMAL(12,4) NOT NULL,
    "heuresPersonne" DECIMAL(10,2) NOT NULL,
    "heuresPrevues" DECIMAL(10,2),
    "tauxObserve" DECIMAL(12,4) NOT NULL,
    "tauxNormalise" DECIMAL(12,4) NOT NULL,
    "facteurs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "date" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskProductivityObservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TaskProductivityObservation_scheduleTaskId_key" ON "TaskProductivityObservation"("scheduleTaskId");

-- CreateIndex
CREATE INDEX "TaskProductivityObservation_workTaskCode_date_idx" ON "TaskProductivityObservation"("workTaskCode", "date");
