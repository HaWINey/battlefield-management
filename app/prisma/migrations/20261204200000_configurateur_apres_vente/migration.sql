-- AlterTable
ALTER TABLE "DemandeService" ADD COLUMN     "element" JSONB,
ADD COLUMN     "photoIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "installe" JSONB,
ADD COLUMN     "portfolio" JSONB;
