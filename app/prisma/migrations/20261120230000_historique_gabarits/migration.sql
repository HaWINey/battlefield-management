-- Import de l'historique (gabarits de soumission d'après l'historique) : ADDITIF seulement (aucune perte possible).
-- Table scopée GabaritSoumissionOrganisation (une ligne par organisation et type de soumission), RLS org_isolation.
-- Retour : migrations-manuelles/2026-11-20-historique-suivi-retour.sql

-- CreateTable
CREATE TABLE "GabaritSoumissionOrganisation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "typeSoumission" TEXT NOT NULL,
    "hypothesesParDefaut" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "exclusionsParDefaut" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "inclusionsParDefaut" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sectionsTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "validite" TEXT,
    "garantie2ans" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GabaritSoumissionOrganisation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GabaritSoumissionOrganisation_organizationId_typeSoumission_key" ON "GabaritSoumissionOrganisation"("organizationId", "typeSoumission");

-- AddForeignKey
ALTER TABLE "GabaritSoumissionOrganisation" ADD CONSTRAINT "GabaritSoumissionOrganisation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Nouvelle table à organizationId : politique org_isolation posée (T7.8).
SELECT public.rls_appliquer_organisation();
