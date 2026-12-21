-- Étape 7 T7.12 (R10) : comptes intercompagnies (éliminés dans les états consolidés).
-- Ajout seul, valeur par défaut false : aucune donnée modifiée.
ALTER TABLE "Account" ADD COLUMN "intercompagnie" BOOLEAN NOT NULL DEFAULT false;
