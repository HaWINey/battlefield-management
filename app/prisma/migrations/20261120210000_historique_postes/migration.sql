-- Import de l'historique, lot H4 (postes, repères, proposition d'estimateur) : ADDITIF seulement (aucune perte possible).
-- Colonnes de PropositionHistorique (clé, section, sources…) et table de plateforme IndicePrix (non scopée : données publiques).
-- Retour : migrations-manuelles/2026-11-20-historique-postes-retour.sql

-- AlterTable
ALTER TABLE "PropositionHistorique" ADD COLUMN     "cle" TEXT,
ADD COLUMN     "dependances" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "indicative" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ordre" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "posteCle" TEXT,
ADD COLUMN     "section" TEXT,
ADD COLUMN     "sources" JSONB,
ADD COLUMN     "titre" TEXT;

-- CreateTable
CREATE TABLE "IndicePrix" (
    "id" TEXT NOT NULL,
    "serie" TEXT NOT NULL DEFAULT 'IPPCR_QC',
    "mois" DATE NOT NULL,
    "valeur" DECIMAL(10,3) NOT NULL,
    "source" TEXT,
    "saisiParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndicePrix_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IndicePrix_serie_mois_key" ON "IndicePrix"("serie", "mois");

-- CreateIndex
CREATE INDEX "PropositionHistorique_organizationId_propositionEstimateurI_idx" ON "PropositionHistorique"("organizationId", "propositionEstimateurId", "ordre");


-- Tables à organisationId (aucune nouvelle ici, IndicePrix est de plateforme) : RLS reposée par précaution.
SELECT public.rls_appliquer_organisation();
