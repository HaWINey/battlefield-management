-- Éditeur de soumission : ajustements manuels au niveau de l'option (prix cible, équipe, équipement, sous-traitance) — additive
ALTER TABLE "EstimateOption" ADD COLUMN "ajustements" JSONB;
