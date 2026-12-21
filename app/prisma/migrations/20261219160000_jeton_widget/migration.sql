-- Vague 18 : liens de widgets pour l'écran d'accueil du téléphone (Scriptable / KWGT). Jeton jamais gardé en clair :
-- empreinte SHA-256 seulement. Migration ADDITIVE. Retour :
--   DROP TABLE "JetonWidget";

-- CreateTable
CREATE TABLE "JetonWidget" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "widgets" JSONB NOT NULL DEFAULT '[]',
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dernierUsageLe" TIMESTAMP(3),
    "revoqueLe" TIMESTAMP(3),

    CONSTRAINT "JetonWidget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JetonWidget_empreinte_key" ON "JetonWidget"("empreinte");

-- CreateIndex
CREATE INDEX "JetonWidget_organizationId_userId_idx" ON "JetonWidget"("organizationId", "userId");

-- RLS (T7.8) : politique org_isolation sur la nouvelle table d'organisation.
SELECT public.rls_appliquer_organisation();
