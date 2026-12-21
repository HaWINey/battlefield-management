-- CreateTable
CREATE TABLE "PlancheMateriaux" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT,
    "clientId" TEXT,
    "ficheId" TEXT,
    "piece" "TypePiece" NOT NULL,
    "nom" TEXT NOT NULL,
    "style" TEXT,
    "gamme" TEXT NOT NULL DEFAULT 'STANDARD',
    "elements" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "renduIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "avisStatut" TEXT NOT NULL DEFAULT 'BROUILLON',
    "avisCommentaire" TEXT,
    "avisEnvoyeAt" TIMESTAMP(3),
    "avisReponduAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlancheMateriaux_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlancheMateriaux_leadId_idx" ON "PlancheMateriaux"("leadId");

-- CreateIndex
CREATE INDEX "PlancheMateriaux_clientId_idx" ON "PlancheMateriaux"("clientId");

-- CreateIndex
CREATE INDEX "PlancheMateriaux_organizationId_idx" ON "PlancheMateriaux"("organizationId");

-- AddForeignKey
ALTER TABLE "PlancheMateriaux" ADD CONSTRAINT "PlancheMateriaux_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlancheMateriaux" ADD CONSTRAINT "PlancheMateriaux_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlancheMateriaux" ADD CONSTRAINT "PlancheMateriaux_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlancheMateriaux" ADD CONSTRAINT "PlancheMateriaux_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RLS (T7.8) : politique org_isolation sur la nouvelle table d'organisation.
SELECT public.rls_appliquer_organisation();
