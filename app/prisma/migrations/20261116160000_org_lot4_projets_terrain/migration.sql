-- Étape 7, lot 4 (projets, terrain, documents, sous-traitants) : organizationId sur 29 tables,
-- uniques composites Project (organizationId, numero) et Resource (organizationId, userId).
--
-- Volumes de prod au 2026-11-16 (SELECT count(*)) : Project 17, ScheduleTask 4, TaskDependency 0, Resource 4,
-- TaskAssignment 0, ScheduleBaseline 0, Todo 44, TodoAssignation 7, Reminder 0, DailyLog 0, TimeClockEntry 19,
-- TimeClockBreak 0, ChangeOrder 0, CostCode 0, BudgetItem 0, PunchListItem 0, Folder 234, FolderShare 2,
-- Document 1544, PartageFichier 2, SousTraitant 724, SousTraitantMessage 108, PrixSousTraitant 5,
-- AttributionSousTraitant 6, DeclarationAvancement 0, ConformiteSousTraitant 1, SignalementChantier 0,
-- SignalementMessage 0, JetonActivation 4 (≈ 2 800 lignes). Aucun trigger sur ces tables. Verrous de quelques ms.
--
-- Backfill SANS UPDATE (méthode du lot 3, la même partout) :
--   ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale'  (valeur par défaut constante = métadonnée,
--     aucune réécriture de table, aucun trigger de ligne) ;
--   ALTER COLUMN "organizationId" DROP DEFAULT                    (les lignes existantes gardent 'org_principale',
--     les nouvelles doivent porter l'organisation explicitement).
-- Aucune ligne n'est modifiée ni supprimée ; les uniques globales sont remplacées par des uniques plus larges
-- (les valeurs existantes restent uniques). Restent GLOBALES (voulu, la ligne trouvée donne l'organisation) :
-- PartageFichier.jeton, JetonActivation.empreinte, SousTraitantMessage.providerId ; et celles qui passent par une
-- ligne déjà scopée : Project.dossierSousTraitantsId, SousTraitant.referrerId, CostCode (projectId, code),
-- TaskDependency, TaskAssignment, FolderShare, TodoAssignation (clé primaire).
-- Vues du portail (schéma portail, scripts/portail-base.sh) : inchangées, elles ne lisent pas cette colonne et
-- filtrent déjà par sous-traitant (une ligne d'une seule organisation).
-- Dépend de 20261115213517_organisation (ligne « org_principale »).

-- (a)+(b) colonnes, existant = Exemple
ALTER TABLE "Project"                   ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ScheduleTask"              ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "TaskDependency"            ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Resource"                  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "TaskAssignment"            ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ScheduleBaseline"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Todo"                      ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "TodoAssignation"           ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Reminder"                  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "DailyLog"                  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "TimeClockEntry"            ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "TimeClockBreak"            ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ChangeOrder"               ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "CostCode"                  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "BudgetItem"                ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "PunchListItem"             ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Folder"                    ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "FolderShare"               ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Document"                  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "PartageFichier"            ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "SousTraitant"              ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "SousTraitantMessage"       ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "PrixSousTraitant"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "AttributionSousTraitant"   ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "DeclarationAvancement"     ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ConformiteSousTraitant"    ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "SignalementChantier"       ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "SignalementMessage"        ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "JetonActivation"           ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';

ALTER TABLE "Project"                   ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ScheduleTask"              ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "TaskDependency"            ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Resource"                  ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "TaskAssignment"            ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ScheduleBaseline"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Todo"                      ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "TodoAssignation"           ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Reminder"                  ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "DailyLog"                  ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "TimeClockEntry"            ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "TimeClockBreak"            ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ChangeOrder"               ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "CostCode"                  ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "BudgetItem"                ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "PunchListItem"             ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Folder"                    ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "FolderShare"               ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Document"                  ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "PartageFichier"            ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "SousTraitant"              ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "SousTraitantMessage"       ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "PrixSousTraitant"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "AttributionSousTraitant"   ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "DeclarationAvancement"     ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ConformiteSousTraitant"    ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "SignalementChantier"       ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "SignalementMessage"        ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "JetonActivation"           ALTER COLUMN "organizationId" DROP DEFAULT;

-- (c) clés étrangères vers Organization (ON DELETE CASCADE)
ALTER TABLE "Project" ADD CONSTRAINT "Project_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduleTask" ADD CONSTRAINT "ScheduleTask_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Resource" ADD CONSTRAINT "Resource_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduleBaseline" ADD CONSTRAINT "ScheduleBaseline_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Todo" ADD CONSTRAINT "Todo_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TodoAssignation" ADD CONSTRAINT "TodoAssignation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DailyLog" ADD CONSTRAINT "DailyLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TimeClockEntry" ADD CONSTRAINT "TimeClockEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TimeClockBreak" ADD CONSTRAINT "TimeClockBreak_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChangeOrder" ADD CONSTRAINT "ChangeOrder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CostCode" ADD CONSTRAINT "CostCode_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BudgetItem" ADD CONSTRAINT "BudgetItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PunchListItem" ADD CONSTRAINT "PunchListItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FolderShare" ADD CONSTRAINT "FolderShare_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Document" ADD CONSTRAINT "Document_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PartageFichier" ADD CONSTRAINT "PartageFichier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SousTraitant" ADD CONSTRAINT "SousTraitant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SousTraitantMessage" ADD CONSTRAINT "SousTraitantMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrixSousTraitant" ADD CONSTRAINT "PrixSousTraitant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AttributionSousTraitant" ADD CONSTRAINT "AttributionSousTraitant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeclarationAvancement" ADD CONSTRAINT "DeclarationAvancement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConformiteSousTraitant" ADD CONSTRAINT "ConformiteSousTraitant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SignalementChantier" ADD CONSTRAINT "SignalementChantier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SignalementMessage" ADD CONSTRAINT "SignalementMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JetonActivation" ADD CONSTRAINT "JetonActivation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- (d) index
CREATE INDEX "ScheduleTask_organizationId_idx" ON "ScheduleTask"("organizationId");
CREATE INDEX "TaskDependency_organizationId_idx" ON "TaskDependency"("organizationId");
CREATE INDEX "TaskAssignment_organizationId_idx" ON "TaskAssignment"("organizationId");
CREATE INDEX "ScheduleBaseline_organizationId_idx" ON "ScheduleBaseline"("organizationId");
CREATE INDEX "Todo_organizationId_idx" ON "Todo"("organizationId");
CREATE INDEX "TodoAssignation_organizationId_idx" ON "TodoAssignation"("organizationId");
CREATE INDEX "Reminder_organizationId_idx" ON "Reminder"("organizationId");
CREATE INDEX "DailyLog_organizationId_idx" ON "DailyLog"("organizationId");
CREATE INDEX "TimeClockEntry_organizationId_idx" ON "TimeClockEntry"("organizationId");
CREATE INDEX "TimeClockBreak_organizationId_idx" ON "TimeClockBreak"("organizationId");
CREATE INDEX "ChangeOrder_organizationId_idx" ON "ChangeOrder"("organizationId");
CREATE INDEX "CostCode_organizationId_idx" ON "CostCode"("organizationId");
CREATE INDEX "BudgetItem_organizationId_idx" ON "BudgetItem"("organizationId");
CREATE INDEX "PunchListItem_organizationId_idx" ON "PunchListItem"("organizationId");
CREATE INDEX "Folder_organizationId_idx" ON "Folder"("organizationId");
CREATE INDEX "FolderShare_organizationId_idx" ON "FolderShare"("organizationId");
CREATE INDEX "Document_organizationId_idx" ON "Document"("organizationId");
CREATE INDEX "PartageFichier_organizationId_idx" ON "PartageFichier"("organizationId");
CREATE INDEX "SousTraitant_organizationId_idx" ON "SousTraitant"("organizationId");
CREATE INDEX "SousTraitantMessage_organizationId_idx" ON "SousTraitantMessage"("organizationId");
CREATE INDEX "PrixSousTraitant_organizationId_idx" ON "PrixSousTraitant"("organizationId");
CREATE INDEX "AttributionSousTraitant_organizationId_idx" ON "AttributionSousTraitant"("organizationId");
CREATE INDEX "DeclarationAvancement_organizationId_idx" ON "DeclarationAvancement"("organizationId");
CREATE INDEX "ConformiteSousTraitant_organizationId_idx" ON "ConformiteSousTraitant"("organizationId");
CREATE INDEX "SignalementChantier_organizationId_idx" ON "SignalementChantier"("organizationId");
CREATE INDEX "SignalementMessage_organizationId_idx" ON "SignalementMessage"("organizationId");
CREATE INDEX "JetonActivation_organizationId_idx" ON "JetonActivation"("organizationId");

-- (e) uniques globales → composites (organisation, clé)
DROP INDEX "Project_numero_key";
DROP INDEX "Resource_userId_key";
CREATE UNIQUE INDEX "Project_organizationId_numero_key" ON "Project"("organizationId", "numero");
CREATE UNIQUE INDEX "Resource_organizationId_userId_key" ON "Resource"("organizationId", "userId");
