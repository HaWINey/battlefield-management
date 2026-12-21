-- CreateEnum
CREATE TYPE "AdLevel" AS ENUM ('CAMPAIGN', 'ADSET', 'AD');

-- CreateTable
CREATE TABLE "AdEntity" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "level" "AdLevel" NOT NULL,
    "externalId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "adsetId" TEXT,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "effectiveStatus" TEXT,
    "objective" TEXT,
    "dailyBudget" DECIMAL(12,2),
    "lifetimeBudget" DECIMAL(12,2),
    "startTime" TIMESTAMP(3),
    "stopTime" TIMESTAMP(3),
    "spendTotal" DECIMAL(12,2),
    "thumbnailUrl" TEXT,
    "imageUrl" TEXT,
    "creative" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdEntity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdInsightDetail" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "level" "AdLevel" NOT NULL,
    "date" DATE NOT NULL,
    "externalId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "adsetId" TEXT,
    "spend" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "leads" INTEGER NOT NULL DEFAULT 0,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdInsightDetail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdEntity_organizationId_platform_campaignId_idx" ON "AdEntity"("organizationId", "platform", "campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "AdEntity_organizationId_platform_level_externalId_key" ON "AdEntity"("organizationId", "platform", "level", "externalId");

-- CreateIndex
CREATE INDEX "AdInsightDetail_organizationId_platform_campaignId_date_idx" ON "AdInsightDetail"("organizationId", "platform", "campaignId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AdInsightDetail_organizationId_platform_level_date_external_key" ON "AdInsightDetail"("organizationId", "platform", "level", "date", "externalId");

-- AddForeignKey
ALTER TABLE "AdEntity" ADD CONSTRAINT "AdEntity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdInsightDetail" ADD CONSTRAINT "AdInsightDetail_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS des nouvelles tables d'organisation (T7.8).
SELECT public.rls_appliquer_organisation();
