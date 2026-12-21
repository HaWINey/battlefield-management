-- Scanner de factures (2026-12-17) : détail lu sur le reçu gardé dans le CRM, alias des fournisseurs, file des reçus.
-- Migration ADDITIVE. Retour :
--   DROP TABLE "RecuScan";
--   ALTER TABLE "Expense" DROP COLUMN "heureAchat", DROP COLUMN "numeroPiece", DROP COLUMN "scanDonnees";
--   ALTER TABLE "Bill" DROP COLUMN "documentId", DROP COLUMN "scanDonnees";
--   ALTER TABLE "Vendor" DROP COLUMN "alias";

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "heureAchat" TEXT,
ADD COLUMN     "numeroPiece" TEXT,
ADD COLUMN     "scanDonnees" JSONB;

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "documentId" TEXT,
ADD COLUMN     "scanDonnees" JSONB;

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "alias" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "RecuScan" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'A_LIRE',
    "origine" TEXT NOT NULL DEFAULT 'BUREAU',
    "documentId" TEXT,
    "texte" TEXT,
    "nomFichier" TEXT,
    "typeFichier" TEXT,
    "soumisParId" TEXT,
    "projetIndiqueId" TEXT,
    "noteTerrain" TEXT,
    "lecture" JSONB,
    "controles" JSONB,
    "erreur" TEXT,
    "essais" INTEGER NOT NULL DEFAULT 0,
    "expenseId" TEXT,
    "billId" TEXT,
    "numeroCree" TEXT,
    "luLe" TIMESTAMP(3),
    "traiteLe" TIMESTAMP(3),
    "traiteParId" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecuScan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecuScan_organizationId_statut_creeLe_idx" ON "RecuScan"("organizationId", "statut", "creeLe");

-- AddForeignKey
ALTER TABLE "RecuScan" ADD CONSTRAINT "RecuScan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
