-- CreateTable
CREATE TABLE "DemandePrixProjet" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "estimateId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "specialite" TEXT NOT NULL,
    "travaux" JSONB NOT NULL DEFAULT '[]',
    "devis" TEXT NOT NULL,
    "secteur" TEXT,
    "delaiSouhaite" TEXT,
    "photoIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "renduIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ficheIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "echeance" TIMESTAMP(3),
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DemandePrixProjet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReponsePrixProjet" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "demandeId" TEXT NOT NULL,
    "sousTraitantId" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'ENVOYEE',
    "montant" DECIMAL(12,2),
    "delai" TEXT,
    "conditions" TEXT,
    "note" TEXT,
    "piecesJointes" JSONB,
    "source" TEXT,
    "envoyeAt" TIMESTAMP(3),
    "relanceAt" TIMESTAMP(3),
    "reponduAt" TIMESTAMP(3),
    "utiliseAt" TIMESTAMP(3),
    "utiliseOptionIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReponsePrixProjet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DemandePrixProjet_ref_key" ON "DemandePrixProjet"("ref");

-- CreateIndex
CREATE INDEX "DemandePrixProjet_estimateId_idx" ON "DemandePrixProjet"("estimateId");

-- CreateIndex
CREATE INDEX "DemandePrixProjet_organizationId_idx" ON "DemandePrixProjet"("organizationId");

-- CreateIndex
CREATE INDEX "ReponsePrixProjet_sousTraitantId_idx" ON "ReponsePrixProjet"("sousTraitantId");

-- CreateIndex
CREATE INDEX "ReponsePrixProjet_organizationId_idx" ON "ReponsePrixProjet"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ReponsePrixProjet_demandeId_sousTraitantId_key" ON "ReponsePrixProjet"("demandeId", "sousTraitantId");

-- AddForeignKey
ALTER TABLE "DemandePrixProjet" ADD CONSTRAINT "DemandePrixProjet_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemandePrixProjet" ADD CONSTRAINT "DemandePrixProjet_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReponsePrixProjet" ADD CONSTRAINT "ReponsePrixProjet_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReponsePrixProjet" ADD CONSTRAINT "ReponsePrixProjet_demandeId_fkey" FOREIGN KEY ("demandeId") REFERENCES "DemandePrixProjet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReponsePrixProjet" ADD CONSTRAINT "ReponsePrixProjet_sousTraitantId_fkey" FOREIGN KEY ("sousTraitantId") REFERENCES "SousTraitant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : politique org_isolation sur les nouvelles tables d'organisation.
SELECT public.rls_appliquer_organisation();
