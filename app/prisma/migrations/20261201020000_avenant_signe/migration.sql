-- AlterTable
ALTER TABLE "ChangeOrder" ADD COLUMN     "envoyeLe" TIMESTAMP(3),
ADD COLUMN     "refusNote" TEXT,
ADD COLUMN     "refuseLe" TIMESTAMP(3),
ADD COLUMN     "signaturePath" TEXT,
ADD COLUMN     "signedAt" TIMESTAMP(3),
ADD COLUMN     "signedIp" TEXT,
ADD COLUMN     "signedName" TEXT;
