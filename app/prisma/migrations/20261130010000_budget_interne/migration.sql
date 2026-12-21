-- Budget interne d'un projet par poste (lib/projects/budget.ts) : colonnes ajoutées à BudgetItem (table VIDE en prod au
-- 2026-11-29), une ligne par poste et par projet. ADDITIVE.
-- Retour : (notes internes)
-- AlterTable
ALTER TABLE "BudgetItem" ADD COLUMN     "ajustement" DECIMAL(12,2),
ADD COLUMN     "depuisListeAchat" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "quantite" DECIMAL(12,2);

-- CreateIndex
CREATE UNIQUE INDEX "BudgetItem_projectId_poste_key" ON "BudgetItem"("projectId", "poste");
