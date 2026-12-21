-- Projets, vague du 2026-11-30 : notes sur les photos, « à retenir » par projet, photos visibles au client et photos
-- pour l'avis, rapport de journée (blocage), déficiences, avenants, rapprochement des virements clients. ADDITIVE
-- (colonnes nullables ou avec valeur par défaut, aucune table neuve).
-- Retour : (notes internes)
-- AlterTable
ALTER TABLE "BankTransaction" ADD COLUMN     "rapprochementClient" JSONB;

-- AlterTable
ALTER TABLE "ChangeOrder" ADD COLUMN     "creeParId" TEXT,
ADD COLUMN     "finRepousseeLe" TIMESTAMP(3),
ADD COLUMN     "photoDocumentId" TEXT;

-- AlterTable
ALTER TABLE "DailyLog" ADD COLUMN     "blocage" TEXT;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "note" TEXT,
ADD COLUMN     "photoAvis" TEXT,
ADD COLUMN     "visibleClient" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "aRetenir" JSONB;

-- AlterTable
ALTER TABLE "PunchListItem" ADD COLUMN     "creeParId" TEXT,
ADD COLUMN     "faitLe" TIMESTAMP(3),
ADD COLUMN     "faitParId" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "photoDocumentId" TEXT;
