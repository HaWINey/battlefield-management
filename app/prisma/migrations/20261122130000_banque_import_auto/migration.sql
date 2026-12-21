-- Plan 20 étape 2 : import automatique des transactions bancaires (poste local → CRM).
-- Additive : nouvelles colonnes nullable / avec défaut, un index unique pour le dédoublonnage. Aucune donnée touchée.
ALTER TABLE "BankAccount"
  ADD COLUMN "sourceChrome" TEXT,
  ADD COLUMN "refExterne" TEXT,
  ADD COLUMN "dernierImport" TIMESTAMP(3);

ALTER TABLE "BankTransaction"
  ADD COLUMN "refBanque" TEXT,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manuel';

-- Dédoublonnage : une même transaction du portail (refBanque) n'entre qu'une fois par compte.
-- refBanque NULL (imports manuels) reste permis en plusieurs exemplaires (NULL distinct en Postgres).
CREATE UNIQUE INDEX "BankTransaction_bankAccountId_refBanque_key" ON "BankTransaction"("bankAccountId", "refBanque");

SELECT public.rls_appliquer_organisation();
