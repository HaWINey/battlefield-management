-- Encadré « Comment payer » des factures : coordonnées du virement Interac par organisation. Additive.
-- Exemple (demande de l'admin, 2026-11-27) : valeurs pré-remplies, et pied de facture ramené au remerciement par défaut
-- (« Merci de votre confiance — Exemple Construction ») : le détail des paiements est maintenant dans l'encadré.
-- Retour : (notes internes) (DROP des 3 colonnes, pied d'avant remis, ligne
--          de "_prisma_migrations" retirée).
-- AlterTable
ALTER TABLE "OrganizationSettings" ADD COLUMN     "interacCourriel" TEXT,
ADD COLUMN     "interacQuestion" TEXT,
ADD COLUMN     "interacReponse" TEXT;

UPDATE "OrganizationSettings"
   SET "interacCourriel" = 'info@exemple-construction.ca', "interacQuestion" = 'travaux', "interacReponse" = 'reponse-exemple', "piedFacture" = NULL
 WHERE "organizationId" = 'org_principale';
