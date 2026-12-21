-- Retour du chantier « cycle » (module 13 R15/R17/R26 : suspension, fermeture/export, rétroaction) : défait SEULEMENT la
-- migration 20261117130000_cycle_de_vie (colonnes de cycle de vie sur "Organization", tables "ExportOrganisation" et
-- "Feedback"). À passer AVANT de remettre l'image d'avant (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-17-cycle-retour.sql
--
-- REFUSE si une entreprise est SUSPENDUE ou FERMÉE (l'image d'avant ne la bloquerait plus ; la réactiver d'abord dans la
-- console, ou décider avec l'admin). Pertes : les signalements (« Signaler un problème ») et l'historique des exports — listés
-- ci-dessous avant l'effacement. Les ZIP d'export restent dans le stockage (« <org>/.exports/ ») : à effacer à la main.
-- La progression de l'assistant de démarrage (AppSetting « demarrage:etat ») est gardée (inoffensive pour l'image d'avant).
\set ON_ERROR_STOP 1
BEGIN;

SELECT o."id", o."nom", o."statut" FROM "Organization" o WHERE o."statut" IN ('SUSPENDUE', 'FERMEE');
SELECT f."organizationId", f."statut", count(*) AS signalements FROM "Feedback" f GROUP BY 1, 2;
SELECT e."organizationId", e."statut", e."cle" FROM "ExportOrganisation" e;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Organization" WHERE "statut" IN ('SUSPENDUE', 'FERMEE')) THEN
    RAISE EXCEPTION 'Retour refusé : entreprise(s) suspendue(s) ou fermée(s) (liste ci-dessus). Les réactiver d''abord. Rien n''a été fait.';
  END IF;
END $$;

-- Jobs du cycle de vie (types inconnus de l'image d'avant : ils passeraient FAILED avec alerte) : annulés.
UPDATE "ScheduledJob" SET "status" = 'CANCELLED' WHERE "type" IN ('EXPORT_ORGANISATION', 'EXPIRATION_EXPORT', 'ECHEANCE_SUPPRESSION') AND "status" IN ('PENDING', 'RUNNING');

DROP TABLE "Feedback";
DROP TABLE "ExportOrganisation";
DROP TYPE "StatutFeedback";
DROP TYPE "StatutExport";
ALTER TABLE "Organization"
  DROP COLUMN "fermeeLe",
  DROP COLUMN "motifSuspension",
  DROP COLUMN "statutAvantSuspension",
  DROP COLUMN "suppressionPrevueLe",
  DROP COLUMN "suspendueLe";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261117130000_cycle_de_vie';

COMMIT;
