-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LeadStage" ADD VALUE 'EN_ATTENTE';
ALTER TYPE "LeadStage" ADD VALUE 'PAS_SUR';
ALTER TYPE "LeadStage" ADD VALUE 'PLUS_TARD';
ALTER TYPE "LeadStage" ADD VALUE 'A_RELANCER';
