-- Étapes client personnalisées par option, garantie par défaut de l'entreprise, brouillon de soumission annulé.
ALTER TABLE "EstimateOption" ADD COLUMN     "etapesClientPerso" JSONB;

ALTER TABLE "OrganizationSettings" ADD COLUMN     "garantieMoisDefaut" INTEGER,
ADD COLUMN     "garantieTexteDefaut" TEXT;

ALTER TABLE "Quote" ADD COLUMN     "brouillonAnnuleLe" TIMESTAMP(3);

-- Verrouillage à l'ENVOI (plus à la génération) : les estimations dont la soumission est encore un BROUILLON
-- jamais signé redeviennent modifiables. Retour : UPDATE "Estimate" SET statut = 'VERROUILLE' WHERE "quoteId" IS NOT NULL;
UPDATE "Estimate" e SET statut = 'CALCULE'
FROM "Quote" q
WHERE e."quoteId" = q.id AND e.statut = 'VERROUILLE' AND q.status = 'BROUILLON' AND q."signedAt" IS NULL;
