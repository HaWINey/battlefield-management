-- Étape 0 R4 — garde-fou base de données : une écriture COMPTABILISE est immuable.
-- Corriger = contrepasser (reverseEntryTx) puis recomptabiliser, jamais UPDATE/DELETE.
-- Seules exceptions : les SET NULL faits par les clés étrangères (projet, code de taxe, auteur,
-- lien de contrepassation supprimés) et le passage BROUILLON → COMPTABILISE.
-- Retour : DROP TRIGGER journal_line_immuable ON "JournalLine"; DROP TRIGGER journal_entry_immuable ON "JournalEntry";
--          DROP FUNCTION journal_line_immuable(); DROP FUNCTION journal_entry_immuable();

CREATE FUNCTION journal_entry_immuable() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE TRIGGER journal_entry_immuable BEFORE UPDATE OR DELETE ON "JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION journal_entry_immuable();

CREATE FUNCTION journal_line_immuable() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE TRIGGER journal_line_immuable BEFORE UPDATE OR DELETE ON "JournalLine"
  FOR EACH ROW EXECUTE FUNCTION journal_line_immuable();
