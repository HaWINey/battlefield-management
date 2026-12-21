-- Disponibilités par type de rendez-vous (heures d'appel distinctes des visites) : ADDITIF seulement.
-- Les plages existantes deviennent "tous" (comportement inchangé).
ALTER TABLE "AvailabilityRule" ADD COLUMN "typeRdv" TEXT NOT NULL DEFAULT 'tous';
