-- API publique /api/v1 (2026-12-19) : clés d'API des administrateurs (empreinte SHA-256 seulement).
-- Migration ADDITIVE. Retour :
--   DROP TABLE "CleApi";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261219200000_cles_api';

-- CreateTable
CREATE TABLE "CleApi" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "creeParId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "prefixe" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "derniereUtilisation" TIMESTAMP(3),
    "revoqueeAt" TIMESTAMP(3),
    "expireAt" TIMESTAMP(3),

    CONSTRAINT "CleApi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CleApi_empreinte_key" ON "CleApi"("empreinte");

-- CreateIndex
CREATE INDEX "CleApi_organizationId_createdAt_idx" ON "CleApi"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "CleApi" ADD CONSTRAINT "CleApi_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
