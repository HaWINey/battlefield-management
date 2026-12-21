-- Spécimen de chèque de l'entreprise (Document.id) imprimé au bas des factures (« Paiement par dépôt direct »).
-- Additive. Retour : ALTER TABLE "OrganizationSettings" DROP COLUMN "specimenChequeDocumentId";
--          + DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261127230000_specimen_cheque';
-- AlterTable
ALTER TABLE "OrganizationSettings" ADD COLUMN     "specimenChequeDocumentId" TEXT;
