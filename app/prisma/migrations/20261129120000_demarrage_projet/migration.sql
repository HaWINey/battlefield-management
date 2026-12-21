-- Module 16 — Démarrage de projet : plan généré à la signature (tâches datées, liste d'achat, équipement, tâches
-- administratives) et courriel de confirmation. ADDITIVE : 4 tables neuves, colonnes neuves avec valeur par défaut.
-- Retour : (notes internes) (DROP des 4 tables et des colonnes, ligne de
--          "_prisma_migrations" retirée).
-- AlterTable
ALTER TABLE "OrganizationSettings" ADD COLUMN     "calendrierFermetures" JSONB,
ADD COLUMN     "calendrierVacancesConstruction" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "courrielConfirmationGabarit" JSONB,
ADD COLUMN     "courrielConfirmationMode" TEXT NOT NULL DEFAULT 'AUTO',
ADD COLUMN     "delaiDebutDefautJoursOuvrables" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "margeAchatJoursOuvrables" INTEGER NOT NULL DEFAULT 2;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "dateDebutProposee" DATE;

-- AlterTable
ALTER TABLE "ScheduleTask" ADD COLUMN     "libelleClient" TEXT,
ADD COLUMN     "modifieManuellement" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "origine" TEXT NOT NULL DEFAULT 'MANUEL',
ADD COLUMN     "sourceRef" TEXT,
ADD COLUMN     "visibleClient" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Todo" ADD COLUMN     "ancrage" TEXT,
ADD COLUMN     "decalageJoursOuvrables" INTEGER,
ADD COLUMN     "origine" TEXT,
ADD COLUMN     "sourceRef" TEXT;

-- CreateTable
CREATE TABLE "ShoppingItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "origine" TEXT NOT NULL,
    "modifieManuellement" BOOLEAN NOT NULL DEFAULT false,
    "sourceRef" TEXT,
    "materialId" TEXT,
    "description" TEXT NOT NULL,
    "quantite" DECIMAL(14,4) NOT NULL,
    "unite" TEXT NOT NULL,
    "vendorId" TEXT,
    "prixUnitaireEstime" DECIMAL(14,4),
    "prixDate" TIMESTAMP(3),
    "montantEstime" DECIMAL(14,2),
    "dateRequise" DATE,
    "dateCommandeAuPlusTard" DATE,
    "modeApprovisionnement" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'A_ACHETER',
    "scheduleTaskId" TEXT,
    "purchaseOrderId" TEXT,
    "billId" TEXT,
    "expenseId" TEXT,
    "achetePar" TEXT,
    "commandeLe" TIMESTAMP(3),
    "recuLe" TIMESTAMP(3),
    "note" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectEquipmentNeed" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "origine" TEXT NOT NULL,
    "modifieManuellement" BOOLEAN NOT NULL DEFAULT false,
    "sourceRef" TEXT,
    "equipmentTypeId" TEXT,
    "description" TEXT NOT NULL,
    "debut" DATE NOT NULL,
    "fin" DATE NOT NULL,
    "mode" TEXT NOT NULL,
    "statut" TEXT NOT NULL,
    "loueurVendorId" TEXT,
    "coutEstime" DECIMAL(14,2),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectEquipmentNeed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectStartTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "typeSoumission" TEXT,
    "categorieTravauxId" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectStartTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectStart" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "estimateId" TEXT,
    "optionsRetenues" INTEGER[],
    "dateSignature" DATE,
    "dateDebutPrevue" DATE,
    "dateFinPrevue" DATE,
    "dateDebutStatut" TEXT NOT NULL,
    "acompteMontant" DECIMAL(14,2),
    "acompteRecuLe" TIMESTAMP(3),
    "genereLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "regenereLe" TIMESTAMP(3),
    "courrielConfirmationStatut" TEXT NOT NULL DEFAULT 'NON_ENVOYE',
    "courrielConfirmationLe" TIMESTAMP(3),
    "courrielConfirmationCopie" JSONB,
    "resume" JSONB,

    CONSTRAINT "ProjectStart_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShoppingItem_organizationId_projectId_statut_idx" ON "ShoppingItem"("organizationId", "projectId", "statut");

-- CreateIndex
CREATE INDEX "ProjectEquipmentNeed_organizationId_projectId_idx" ON "ProjectEquipmentNeed"("organizationId", "projectId");

-- CreateIndex
CREATE INDEX "ProjectStartTemplate_organizationId_idx" ON "ProjectStartTemplate"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectStart_projectId_key" ON "ProjectStart"("projectId");

-- CreateIndex
CREATE INDEX "ProjectStart_organizationId_idx" ON "ProjectStart"("organizationId");

-- AddForeignKey
ALTER TABLE "ShoppingItem" ADD CONSTRAINT "ShoppingItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingItem" ADD CONSTRAINT "ShoppingItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectEquipmentNeed" ADD CONSTRAINT "ProjectEquipmentNeed_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectEquipmentNeed" ADD CONSTRAINT "ProjectEquipmentNeed_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStartTemplate" ADD CONSTRAINT "ProjectStartTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStart" ADD CONSTRAINT "ProjectStart_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStart" ADD CONSTRAINT "ProjectStart_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

SELECT public.rls_appliquer_organisation();
