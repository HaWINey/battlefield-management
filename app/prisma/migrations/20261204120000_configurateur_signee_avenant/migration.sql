-- AlterTable
ALTER TABLE "ChangeOrder" ADD COLUMN     "configurateur3d" JSONB;

-- AlterTable
ALTER TABLE "ConfigurateurSignature" ADD COLUMN     "changeOrderId" TEXT,
ALTER COLUMN "quoteId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "ConfigurateurSignature_changeOrderId_key" ON "ConfigurateurSignature"("changeOrderId");

-- AddForeignKey
ALTER TABLE "ConfigurateurSignature" ADD CONSTRAINT "ConfigurateurSignature_changeOrderId_fkey" FOREIGN KEY ("changeOrderId") REFERENCES "ChangeOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- I6 : une référence vient d'une soumission (quoteId) OU d'un avenant (changeOrderId), jamais des deux.
-- « Au plus un » plutôt que « exactement un » : la clé étrangère ON DELETE SET NULL vide changeOrderId si l'avenant est
-- supprimé (la version reste dans l'historique, sans source).
ALTER TABLE "ConfigurateurSignature" ADD CONSTRAINT "ConfigurateurSignature_une_source_check" CHECK (num_nonnulls("quoteId", "changeOrderId") <= 1);
