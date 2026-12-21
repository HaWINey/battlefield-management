-- Retour du lot 3 de l'étape 7 (multi-entreprise, comptabilité) : défait SEULEMENT la migration
--   20261116150000_org_lot3_comptabilite
-- dans l'ordre inverse. Les lots 1 et Membership restent (leur retour : 2026-11-16-org-lot1-retour.sql).
-- À passer AVANT de remettre l'image d'avant le lot 3 (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-org-lot3-retour.sql
--
-- Pertes : AUCUNE pour Exemple. La colonne ne vaut que 'org_principale' tant qu'aucune autre organisation n'a de
-- comptabilité ; aucune ligne n'est modifiée (DROP COLUMN = métadonnée : ni UPDATE, ni trigger de ligne,
-- les écritures COMPTABILISE restent intactes ; vérifié sur base jetable : n_tup_upd/n_tup_del inchangés,
-- empreinte et balance identiques).
-- Si une AUTRE organisation a des données comptables, ce script REFUSE de continuer (rien n'est fait) :
-- l'ancien schéma ne sait pas les séparer (numéros FAC-/EJ-… et comptes en double) et ses écritures
-- COMPTABILISE ne peuvent pas être supprimées (trigger d'immuabilité, règle absolue). Décision à prendre
-- avec l'admin (exporter puis retirer cette organisation) avant tout retour.
\set ON_ERROR_STOP 1
BEGIN;

DO $$
DECLARE n bigint := 0; t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Account', 'TaxCode', 'JournalEntry', 'JournalLine', 'AcctSequence', 'Invoice', 'InvoiceLine', 'Payment', 'Bill', 'BillLine', 'Expense', 'RecurringExpense', 'FixedAsset', 'PeriodClosing', 'BankAccount', 'BankTransaction'] LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE "organizationId" <> %L', t, 'org_principale') INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION 'Retour du lot 3 refusé : % ligne(s) de % appartiennent à une autre organisation que org_principale', n, t;
    END IF;
  END LOOP;
END $$;

-- 1) Trigger d'immuabilité : version de 20261115220000_journal_immuable (sans organizationId), remise
--    AVANT de retirer la colonne (la nouvelle version la lit).
CREATE OR REPLACE FUNCTION journal_entry_immuable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."statut" <> 'COMPTABILISE' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Écriture % comptabilisée : suppression interdite (contrepasser)', OLD."numero" USING ERRCODE = 'P0001';
  END IF;
  IF NEW."numero" IS DISTINCT FROM OLD."numero"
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

-- 2) AcctSequence : clé primaire (key) d'origine.
ALTER TABLE "AcctSequence" DROP CONSTRAINT "AcctSequence_pkey";
ALTER TABLE "AcctSequence" DROP COLUMN "organizationId";
ALTER TABLE "AcctSequence" ADD CONSTRAINT "AcctSequence_pkey" PRIMARY KEY ("key");

-- 3) Colonnes : DROP COLUMN emporte la clé étrangère, les index et les uniques composites qui la contiennent.
ALTER TABLE "Account"          DROP COLUMN "organizationId";
ALTER TABLE "TaxCode"          DROP COLUMN "organizationId";
ALTER TABLE "JournalEntry"     DROP COLUMN "organizationId";
ALTER TABLE "JournalLine"      DROP COLUMN "organizationId";
ALTER TABLE "Invoice"          DROP COLUMN "organizationId";
ALTER TABLE "InvoiceLine"      DROP COLUMN "organizationId";
ALTER TABLE "Payment"          DROP COLUMN "organizationId";
ALTER TABLE "Bill"             DROP COLUMN "organizationId";
ALTER TABLE "BillLine"         DROP COLUMN "organizationId";
ALTER TABLE "Expense"          DROP COLUMN "organizationId";
ALTER TABLE "RecurringExpense" DROP COLUMN "organizationId";
ALTER TABLE "FixedAsset"       DROP COLUMN "organizationId";
ALTER TABLE "PeriodClosing"    DROP COLUMN "organizationId";
ALTER TABLE "BankAccount"      DROP COLUMN "organizationId";
ALTER TABLE "BankTransaction"  DROP COLUMN "organizationId";

-- 4) Uniques globales d'origine.
CREATE UNIQUE INDEX "Account_numero_key" ON "Account"("numero");
CREATE UNIQUE INDEX "TaxCode_code_key" ON "TaxCode"("code");
CREATE UNIQUE INDEX "JournalEntry_numero_key" ON "JournalEntry"("numero");
CREATE UNIQUE INDEX "Invoice_numero_key" ON "Invoice"("numero");
CREATE UNIQUE INDEX "Payment_numero_key" ON "Payment"("numero");
CREATE UNIQUE INDEX "Bill_numero_key" ON "Bill"("numero");
CREATE UNIQUE INDEX "Expense_numero_key" ON "Expense"("numero");

DELETE FROM "_prisma_migrations" WHERE migration_name = '20261116150000_org_lot3_comptabilite';

COMMIT;
