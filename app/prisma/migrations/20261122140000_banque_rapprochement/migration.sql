-- Plan 20 étape 3 : catalogue des transactions bancaires et lien avec les dépenses / paiements déjà saisis.
-- Additive. Les transactions déjà marquées « rapprochées » à la main deviennent LIE (sans lien précis).
ALTER TABLE "BankTransaction"
  ADD COLUMN "categorie" TEXT,
  ADD COLUMN "contrepartie" TEXT,
  ADD COLUMN "statut" TEXT NOT NULL DEFAULT 'A_CLASSER',
  ADD COLUMN "lienType" TEXT,
  ADD COLUMN "lienId" TEXT,
  ADD COLUMN "lienAuto" BOOLEAN NOT NULL DEFAULT false;

UPDATE "BankTransaction" SET "statut" = 'LIE' WHERE "rapproche" = true;

CREATE UNIQUE INDEX "BankTransaction_organizationId_lienType_lienId_key" ON "BankTransaction"("organizationId", "lienType", "lienId");
CREATE INDEX "BankTransaction_bankAccountId_statut_idx" ON "BankTransaction"("bankAccountId", "statut");

SELECT public.rls_appliquer_organisation();
