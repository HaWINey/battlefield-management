-- L4-01 (lots 4 et 7, vague 1) : dates des « premières fois » — premier appel et premier contact d'un lead, premier envoi
-- d'une soumission. Migration ADDITIVE : 3 colonnes nullables + 2 index, aucune donnée touchée. SQL au format de
-- `prisma migrate diff`. Rattrapage des anciennes lignes : app/scripts/rattrapage-premieres-fois.ts (aperçu par défaut).
--
-- Retour (à lancer AVANT de redémarrer une image d'avant cette migration ; perd seulement ces dates) :
--   DROP INDEX IF EXISTS "Lead_organizationId_createdAt_idx", "Quote_organizationId_premierEnvoiLe_idx";
--   ALTER TABLE "Lead" DROP COLUMN IF EXISTS "premierAppelLe", DROP COLUMN IF EXISTS "premierContactLe";
--   ALTER TABLE "Quote" DROP COLUMN IF EXISTS "premierEnvoiLe";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261216230000_premieres_fois';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "premierAppelLe" TIMESTAMP(3),
ADD COLUMN     "premierContactLe" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "premierEnvoiLe" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Lead_organizationId_createdAt_idx" ON "Lead"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Quote_organizationId_premierEnvoiLe_idx" ON "Quote"("organizationId", "premierEnvoiLe");
