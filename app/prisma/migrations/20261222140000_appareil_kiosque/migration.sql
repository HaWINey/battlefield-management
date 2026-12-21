-- L5-08 (vague 22) : kiosque de pointage sur un appareil dédié, sans session de bureau. Code d'appairage et jeton
-- d'appareil jamais gardés en clair : empreintes SHA-256 seulement. Migration ADDITIVE. Retour :
--   DROP TABLE "AppareilKiosque";
--   ALTER TABLE "TimeClockEntry" DROP COLUMN "appareilKiosqueId";

-- AlterTable
ALTER TABLE "TimeClockEntry" ADD COLUMN "appareilKiosqueId" TEXT;

-- CreateTable
CREATE TABLE "AppareilKiosque" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "jetonHash" TEXT,
    "codeHash" TEXT,
    "codeExpireLe" TIMESTAMP(3),
    "creeParId" TEXT NOT NULL,
    "appaireLe" TIMESTAMP(3),
    "appaireIp" TEXT,
    "appaireAgent" TEXT,
    "derniereUtilisation" TIMESTAMP(3),
    "revoqueLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppareilKiosque_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AppareilKiosque_jetonHash_key" ON "AppareilKiosque"("jetonHash");

-- CreateIndex
CREATE UNIQUE INDEX "AppareilKiosque_codeHash_key" ON "AppareilKiosque"("codeHash");

-- CreateIndex
CREATE INDEX "AppareilKiosque_organizationId_idx" ON "AppareilKiosque"("organizationId");

-- RLS (T7.8) : politique org_isolation sur la nouvelle table d'organisation.
SELECT public.rls_appliquer_organisation();
