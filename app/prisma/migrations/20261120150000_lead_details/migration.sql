-- Demande structurée d'un lead (lib/leads/details.ts). Additive : colonne JSON nullable, rien d'existant modifié.
-- Retour : ALTER TABLE "Lead" DROP COLUMN "details";
ALTER TABLE "Lead" ADD COLUMN "details" JSONB;
