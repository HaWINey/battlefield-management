-- Retour du lot 4 de l'étape 7 (multi-entreprise) : défait SEULEMENT la migration
--   20261116160000_org_lot4_projets_terrain (organizationId sur projets, terrain, documents, sous-traitants)
-- dans l'ordre inverse. Les lots 1, 2 (et 3) restent : leurs retours sont à passer APRÈS celui-ci si on recule plus loin.
-- À passer AVANT de remettre l'image d'avant le lot 4 (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-org-lot4-retour.sql
-- Vues du portail (schéma portail) : AUCUNE ne lit organizationId, elles restent valides (DROP COLUMN passe) ;
-- rien à relancer. Par prudence après un retour : scripts/portail-base.sh crm-postgres <mdp> (idempotent).
--
-- Pertes :
--   - AUCUNE pour Exemple : la colonne ne vaut que 'org_principale' tant qu'aucune autre organisation n'existe.
--   - Lignes d'une AUTRE organisation dans les 29 tables : SUPPRIMÉES (l'ancien schéma ne sait pas les séparer ;
--     Project.numero et Resource.userId redeviendraient uniques globalement). Effets des clés étrangères des autres
--     tables : Activity, PurchaseOrder (CASCADE depuis Project), ChatPieceJointe (CASCADE depuis Document) et les
--     comptes portail User.sousTraitantId (CASCADE depuis SousTraitant : comptes SOUS_TRAITANT de l'autre
--     organisation SUPPRIMÉS) ; Quote, JournalLine, Invoice(Line), Bill(Line), Expense, RecurringExpense, ContentPost,
--     FichePiece : projectId mis à NULL. Si une contrainte refuse (RESTRICT, trigger), le script ÉCHOUE et rien n'est
--     fait (transaction).
\set ON_ERROR_STOP 1
BEGIN;

-- Lignes des autres organisations (enfants d'abord ; les cascades font le reste).
DELETE FROM "SignalementMessage"       WHERE "organizationId" <> 'org_principale';
DELETE FROM "SignalementChantier"      WHERE "organizationId" <> 'org_principale';
DELETE FROM "DeclarationAvancement"    WHERE "organizationId" <> 'org_principale';
DELETE FROM "ConformiteSousTraitant"   WHERE "organizationId" <> 'org_principale';
DELETE FROM "AttributionSousTraitant"  WHERE "organizationId" <> 'org_principale';
DELETE FROM "PrixSousTraitant"         WHERE "organizationId" <> 'org_principale';
DELETE FROM "SousTraitantMessage"      WHERE "organizationId" <> 'org_principale';
DELETE FROM "JetonActivation"          WHERE "organizationId" <> 'org_principale';
DELETE FROM "PartageFichier"           WHERE "organizationId" <> 'org_principale';
DELETE FROM "FolderShare"              WHERE "organizationId" <> 'org_principale';
DELETE FROM "TimeClockBreak"           WHERE "organizationId" <> 'org_principale';
DELETE FROM "TimeClockEntry"           WHERE "organizationId" <> 'org_principale';
DELETE FROM "TaskAssignment"           WHERE "organizationId" <> 'org_principale';
DELETE FROM "ScheduleBaseline"         WHERE "organizationId" <> 'org_principale';
DELETE FROM "TaskDependency"           WHERE "organizationId" <> 'org_principale';
DELETE FROM "BudgetItem"               WHERE "organizationId" <> 'org_principale';
DELETE FROM "CostCode"                 WHERE "organizationId" <> 'org_principale';
DELETE FROM "ChangeOrder"              WHERE "organizationId" <> 'org_principale';
DELETE FROM "PunchListItem"            WHERE "organizationId" <> 'org_principale';
DELETE FROM "DailyLog"                 WHERE "organizationId" <> 'org_principale';
DELETE FROM "Reminder"                 WHERE "organizationId" <> 'org_principale';
DELETE FROM "TodoAssignation"          WHERE "organizationId" <> 'org_principale';
DELETE FROM "Todo"                     WHERE "organizationId" <> 'org_principale';
DELETE FROM "Document"                 WHERE "organizationId" <> 'org_principale';
DELETE FROM "ScheduleTask"             WHERE "organizationId" <> 'org_principale';
DELETE FROM "Resource"                 WHERE "organizationId" <> 'org_principale';
DELETE FROM "Project"                  WHERE "organizationId" <> 'org_principale';
DELETE FROM "Folder"                   WHERE "organizationId" <> 'org_principale';
DELETE FROM "SousTraitant"             WHERE "organizationId" <> 'org_principale';

-- Uniques composites → uniques globales d'origine (après le nettoyage : valeurs uniques).
DROP INDEX "Resource_organizationId_userId_key";
DROP INDEX "Project_organizationId_numero_key";

-- Colonnes : DROP COLUMN emporte la clé étrangère et l'index organizationId.
ALTER TABLE "JetonActivation"           DROP COLUMN "organizationId";
ALTER TABLE "SignalementMessage"        DROP COLUMN "organizationId";
ALTER TABLE "SignalementChantier"       DROP COLUMN "organizationId";
ALTER TABLE "ConformiteSousTraitant"    DROP COLUMN "organizationId";
ALTER TABLE "DeclarationAvancement"     DROP COLUMN "organizationId";
ALTER TABLE "AttributionSousTraitant"   DROP COLUMN "organizationId";
ALTER TABLE "PrixSousTraitant"          DROP COLUMN "organizationId";
ALTER TABLE "SousTraitantMessage"       DROP COLUMN "organizationId";
ALTER TABLE "SousTraitant"              DROP COLUMN "organizationId";
ALTER TABLE "PartageFichier"            DROP COLUMN "organizationId";
ALTER TABLE "Document"                  DROP COLUMN "organizationId";
ALTER TABLE "FolderShare"               DROP COLUMN "organizationId";
ALTER TABLE "Folder"                    DROP COLUMN "organizationId";
ALTER TABLE "PunchListItem"             DROP COLUMN "organizationId";
ALTER TABLE "BudgetItem"                DROP COLUMN "organizationId";
ALTER TABLE "CostCode"                  DROP COLUMN "organizationId";
ALTER TABLE "ChangeOrder"               DROP COLUMN "organizationId";
ALTER TABLE "TimeClockBreak"            DROP COLUMN "organizationId";
ALTER TABLE "TimeClockEntry"            DROP COLUMN "organizationId";
ALTER TABLE "DailyLog"                  DROP COLUMN "organizationId";
ALTER TABLE "Reminder"                  DROP COLUMN "organizationId";
ALTER TABLE "TodoAssignation"           DROP COLUMN "organizationId";
ALTER TABLE "Todo"                      DROP COLUMN "organizationId";
ALTER TABLE "ScheduleBaseline"          DROP COLUMN "organizationId";
ALTER TABLE "TaskAssignment"            DROP COLUMN "organizationId";
ALTER TABLE "Resource"                  DROP COLUMN "organizationId";
ALTER TABLE "TaskDependency"            DROP COLUMN "organizationId";
ALTER TABLE "ScheduleTask"              DROP COLUMN "organizationId";
ALTER TABLE "Project"                   DROP COLUMN "organizationId";

CREATE UNIQUE INDEX "Resource_userId_key" ON "Resource"("userId");
CREATE UNIQUE INDEX "Project_numero_key" ON "Project"("numero");

DELETE FROM "_prisma_migrations" WHERE migration_name = '20261116160000_org_lot4_projets_terrain';

COMMIT;
