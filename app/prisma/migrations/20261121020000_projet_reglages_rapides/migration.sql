-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "attenteDe" "ClientAttente",
ADD COLUMN     "attenteDepuis" TIMESTAMP(3),
ADD COLUMN     "attenteNote" TEXT,
ADD COLUMN     "priorite" "ClientPriorite" NOT NULL DEFAULT 'NORMALE';
