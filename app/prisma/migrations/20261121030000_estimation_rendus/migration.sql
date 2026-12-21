-- AlterTable : rendus IA joints à la soumission (Clients unifiés, lot 4). Additive ; retour : ALTER TABLE "Estimate" DROP COLUMN "renduIds";
ALTER TABLE "Estimate" ADD COLUMN     "renduIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
