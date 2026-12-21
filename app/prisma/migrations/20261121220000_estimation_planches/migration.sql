-- AlterTable
ALTER TABLE "Estimate" ADD COLUMN     "plancheIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
