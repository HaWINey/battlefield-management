-- AlterEnum
ALTER TYPE "LeadSource" ADD VALUE 'VISUALISEUR_IA';

-- CreateTable
CREATE TABLE "VisualiseurRendu" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deviceId" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "style" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "rejectReason" TEXT,
    "model" TEXT,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "beforeKey" TEXT,
    "afterKey" TEXT,
    "previewKey" TEXT,
    "phoneE164" TEXT,
    "leadId" TEXT,
    "unlockedAt" TIMESTAMP(3),
    "purgedAt" TIMESTAMP(3),

    CONSTRAINT "VisualiseurRendu_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisualiseurDepense" (
    "day" TEXT NOT NULL,
    "totalUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "renders" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "VisualiseurDepense_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE UNIQUE INDEX "VisualiseurRendu_phoneE164_key" ON "VisualiseurRendu"("phoneE164");

-- CreateIndex
CREATE INDEX "VisualiseurRendu_deviceId_idx" ON "VisualiseurRendu"("deviceId");

-- CreateIndex
CREATE INDEX "VisualiseurRendu_ipHash_createdAt_idx" ON "VisualiseurRendu"("ipHash", "createdAt");
