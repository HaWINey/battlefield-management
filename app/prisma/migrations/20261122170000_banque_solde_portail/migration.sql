-- Plan 20 phase 2b : dernier solde lu sur le portail de la banque (additive, sans perte).
-- Retour : ALTER TABLE "BankAccount" DROP COLUMN "soldeBanque", DROP COLUMN "soldeLe";
ALTER TABLE "BankAccount" ADD COLUMN "soldeBanque" DECIMAL(14,2), ADD COLUMN "soldeLe" TIMESTAMP(3);
