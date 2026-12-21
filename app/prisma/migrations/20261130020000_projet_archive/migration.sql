-- Projets : archivage (retiré de la liste, rien n'est supprimé). ADDITIVE.
-- Retour : ALTER TABLE "Project" DROP COLUMN "archivedAt"; DELETE FROM "_prisma_migrations" WHERE migration_name = '20261130020000_projet_archive';
-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "archivedAt" TIMESTAMP(3);
