-- Import de l'historique, lot H5 (suivi des valeurs acceptées) : ADDITIF seulement (aucune perte possible).
-- Raison et date « à revoir » d'une valeur acceptée dont la source a changé (PropositionHistorique).
-- Retour : migrations-manuelles/2026-11-20-historique-suivi-retour.sql

-- AlterTable
ALTER TABLE "PropositionHistorique" ADD COLUMN     "aRevoirLe" TIMESTAMP(3),
ADD COLUMN     "raisonRevoir" TEXT;

-- Aucune nouvelle table ici : RLS reposée par précaution.
SELECT public.rls_appliquer_organisation();
