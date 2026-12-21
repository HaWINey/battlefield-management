-- Étape 7, lot 3 (comptabilité) : organizationId sur 16 tables, contraintes uniques composites,
-- clé primaire (organizationId, key) de AcctSequence, trigger d'immuabilité étendu à organizationId.
--
-- Volumes de prod au 2026-11-16 (SELECT count(*)) : Account 79, TaxCode 5, JournalEntry 923 (toutes
-- COMPTABILISE), JournalLine 3450, AcctSequence 5 (invoice, payment, bill, expense, journal), Invoice 22,
-- InvoiceLine 29, Payment 46, Bill 7, BillLine 7, Expense 769, FixedAsset 2, RecurringExpense 0,
-- PeriodClosing 0, BankAccount 0, BankTransaction 0. Verrous de quelques millisecondes.
--
-- ⚠️ BACKFILL SANS UPDATE. Le trigger journal_immuable (20261115220000) refuse tout UPDATE d'une écriture
-- COMPTABILISE et de ses lignes : la règle R1 (colonne nullable → UPDATE → NOT NULL) est donc
-- remplacée, sur TOUTES les tables (même méthode partout), par
--   ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale'   (Postgres 11+ : valeur par défaut
--     constante = métadonnée, aucune réécriture de la table, AUCUN trigger de ligne déclenché)
--   ALTER COLUMN "organizationId" DROP DEFAULT                     (métadonnée seulement : les lignes
--     existantes gardent 'org_principale', les nouvelles doivent porter l'organisation explicitement).
-- Aucune ligne n'est modifiée ni supprimée. Vérifié sur base jetable (pg_stat_user_tables.n_tup_upd = 0,
-- empreinte md5 des écritures identique avant/après, balance identique).
-- Dépend de 20261115213517_organisation (ligne « org_principale »).

-- (a)+(b) colonnes, existant = Exemple
ALTER TABLE "Account"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "TaxCode"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "JournalEntry"     ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "JournalLine"      ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "AcctSequence"     ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Invoice"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "InvoiceLine"      ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Payment"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Bill"             ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "BillLine"         ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Expense"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "RecurringExpense" ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "FixedAsset"       ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "PeriodClosing"    ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "BankAccount"      ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "BankTransaction"  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';

ALTER TABLE "Account"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "TaxCode"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "JournalEntry"     ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "JournalLine"      ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "AcctSequence"     ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Invoice"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "InvoiceLine"      ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Payment"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Bill"             ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "BillLine"         ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Expense"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "RecurringExpense" ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "FixedAsset"       ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "PeriodClosing"    ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "BankAccount"      ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "BankTransaction"  ALTER COLUMN "organizationId" DROP DEFAULT;

-- (c) uniques globales → composites (organisation, clé métier)
DROP INDEX "Account_numero_key";
DROP INDEX "TaxCode_code_key";
DROP INDEX "JournalEntry_numero_key";
DROP INDEX "Invoice_numero_key";
DROP INDEX "Payment_numero_key";
DROP INDEX "Bill_numero_key";
DROP INDEX "Expense_numero_key";
CREATE UNIQUE INDEX "Account_organizationId_numero_key" ON "Account"("organizationId", "numero");
CREATE UNIQUE INDEX "TaxCode_organizationId_code_key" ON "TaxCode"("organizationId", "code");
CREATE UNIQUE INDEX "JournalEntry_organizationId_numero_key" ON "JournalEntry"("organizationId", "numero");
CREATE UNIQUE INDEX "Invoice_organizationId_numero_key" ON "Invoice"("organizationId", "numero");
CREATE UNIQUE INDEX "Payment_organizationId_numero_key" ON "Payment"("organizationId", "numero");
CREATE UNIQUE INDEX "Bill_organizationId_numero_key" ON "Bill"("organizationId", "numero");
CREATE UNIQUE INDEX "Expense_organizationId_numero_key" ON "Expense"("organizationId", "numero");

-- Séquences : une par (organisation, clé) → numérotation EJ-/FAC-/PAY-/FF-/DEP- propre à chaque organisation
-- (celle de Exemple continue : mêmes lignes, mêmes valeurs).
ALTER TABLE "AcctSequence" DROP CONSTRAINT "AcctSequence_pkey",
ADD CONSTRAINT "AcctSequence_pkey" PRIMARY KEY ("organizationId", "key");

-- Index des tables sans unique composite
CREATE INDEX "JournalLine_organizationId_idx" ON "JournalLine"("organizationId");
CREATE INDEX "InvoiceLine_organizationId_idx" ON "InvoiceLine"("organizationId");
CREATE INDEX "BillLine_organizationId_idx" ON "BillLine"("organizationId");
CREATE INDEX "RecurringExpense_organizationId_idx" ON "RecurringExpense"("organizationId");
CREATE INDEX "FixedAsset_organizationId_idx" ON "FixedAsset"("organizationId");
CREATE INDEX "PeriodClosing_organizationId_idx" ON "PeriodClosing"("organizationId");
CREATE INDEX "BankAccount_organizationId_idx" ON "BankAccount"("organizationId");
CREATE INDEX "BankTransaction_organizationId_idx" ON "BankTransaction"("organizationId");

-- Clés étrangères (validation = lecture des lignes, aucun trigger de ligne sur la table visée)
ALTER TABLE "Account" ADD CONSTRAINT "Account_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TaxCode" ADD CONSTRAINT "TaxCode_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AcctSequence" ADD CONSTRAINT "AcctSequence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PeriodClosing" ADD CONSTRAINT "PeriodClosing_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Trigger d'immuabilité (étape 0 R4), nouvelle version : une écriture COMPTABILISE ne change pas non plus
-- d'organisation (ni elle ni ses lignes). Seul ajout : la condition sur "organizationId" ; le reste est
-- identique à 20261115220000_journal_immuable. Les triggers existants appellent ces fonctions par leur
-- nom : CREATE OR REPLACE suffit. Retour : l'ancienne version (migrations-manuelles/2026-11-16-org-lot3-retour.sql).
CREATE OR REPLACE FUNCTION journal_entry_immuable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."statut" <> 'COMPTABILISE' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Écriture % comptabilisée : suppression interdite (contrepasser)', OLD."numero" USING ERRCODE = 'P0001';
  END IF;
  IF NEW."numero" IS DISTINCT FROM OLD."numero"
     OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."date" IS DISTINCT FROM OLD."date"
     OR NEW."description" IS DISTINCT FROM OLD."description"
     OR NEW."sourceType" IS DISTINCT FROM OLD."sourceType"
     OR NEW."sourceId" IS DISTINCT FROM OLD."sourceId"
     OR NEW."statut" IS DISTINCT FROM OLD."statut"
     OR (NEW."reversalOfId" IS DISTINCT FROM OLD."reversalOfId" AND NEW."reversalOfId" IS NOT NULL)
     OR (NEW."createdById" IS DISTINCT FROM OLD."createdById" AND NEW."createdById" IS NOT NULL) THEN
    RAISE EXCEPTION 'Écriture % comptabilisée : modification interdite (contrepasser)', OLD."numero" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION journal_line_immuable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  st "JournalStatut";
BEGIN
  SELECT "statut" INTO st FROM "JournalEntry" WHERE "id" = OLD."journalEntryId";
  IF st IS DISTINCT FROM 'COMPTABILISE' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Ligne d''une écriture comptabilisée : suppression interdite (contrepasser)' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."journalEntryId" IS DISTINCT FROM OLD."journalEntryId"
     OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."accountId" IS DISTINCT FROM OLD."accountId"
     OR NEW."debit" IS DISTINCT FROM OLD."debit"
     OR NEW."credit" IS DISTINCT FROM OLD."credit"
     OR NEW."description" IS DISTINCT FROM OLD."description"
     OR NEW."ordre" IS DISTINCT FROM OLD."ordre"
     OR (NEW."projectId" IS DISTINCT FROM OLD."projectId" AND NEW."projectId" IS NOT NULL)
     OR (NEW."taxCodeId" IS DISTINCT FROM OLD."taxCodeId" AND NEW."taxCodeId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Ligne d''une écriture comptabilisée : modification interdite (contrepasser)' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
