-- Vague 19, lot 8 (L8-02, côté bureau) : feuille de sélections d'un projet (choix du client, allocation, date limite
-- reliée au Gantt). Migration ADDITIVE (table nouvelle). Retour :
--   DROP TABLE "SelectionProjet";
-- (aucune autre table ne la référence).

-- CreateTable
CREATE TABLE "SelectionProjet" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "piece" TEXT,
    "allocation" DECIMAL(12,2),
    "dateLimite" DATE,
    "delaiCommandeJours" INTEGER NOT NULL DEFAULT 14,
    "statut" TEXT NOT NULL DEFAULT 'A_CHOISIR',
    "choix" TEXT,
    "coutReel" DECIMAL(12,2),
    "scheduleTaskId" TEXT,
    "shoppingItemId" TEXT,
    "note" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SelectionProjet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SelectionProjet_organizationId_projectId_idx" ON "SelectionProjet"("organizationId", "projectId");

-- AddForeignKey
ALTER TABLE "SelectionProjet" ADD CONSTRAINT "SelectionProjet_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SelectionProjet" ADD CONSTRAINT "SelectionProjet_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : politique org_isolation sur la nouvelle table d'organisation.
SELECT public.rls_appliquer_organisation();
