-- Étape 7, lot 6 (infrastructure transversale) : organizationId sur AppSetting, ScheduledJob, AuditLog,
-- ActionEnAttente, PushAbonnement ; clé primaire (organizationId, key) de AppSetting.
--
-- Volumes de prod au 2026-11-16 (SELECT count(*)) : AppSetting 69, ScheduledJob 6141 (PENDING 4852, DONE 1029,
-- CANCELLED 260), AuditLog 2051, ActionEnAttente 0, PushAbonnement 0. Aucun trigger sur ces tables.
-- Verrous de quelques ms (ScheduledJob : index + FK sur 6141 lignes ; le répartiteur attend au plus ce délai).
--
-- Backfill SANS UPDATE (méthode des lots 3 à 5) :
--   ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale'  (défaut constant = métadonnée, aucune réécriture) ;
--   ALTER COLUMN "organizationId" DROP DEFAULT                    (les nouvelles lignes portent l'organisation).
-- Aucune ligne n'est modifiée ni supprimée. AppSetting : clé primaire key → (organizationId, key) (les clés
-- existantes restent uniques). Les réglages « plateforme » (sante:*, alerte-bug:*, carte:appels:*,
-- mcp_oauth_generation…) restent dans l'organisation opératrice (lib/reglages.ts, DECISIONS.md lot 6).
-- PushAbonnement.endpoint reste UNIQUE GLOBAL (identifiant du navigateur ; la ligne donne l'organisation).
-- Dépend de 20261115213517_organisation (ligne « org_principale »).

-- (a)+(b) colonnes, existant = Exemple
ALTER TABLE "AppSetting"      ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ScheduledJob"    ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "AuditLog"        ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ActionEnAttente" ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "PushAbonnement"  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';

ALTER TABLE "AppSetting"      ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ScheduledJob"    ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "AuditLog"        ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ActionEnAttente" ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "PushAbonnement"  ALTER COLUMN "organizationId" DROP DEFAULT;

-- (c) clé primaire composite, clés étrangères (ON DELETE CASCADE) et index
ALTER TABLE "AppSetting" DROP CONSTRAINT "AppSetting_pkey",
ADD CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("organizationId", "key");

CREATE INDEX "ActionEnAttente_organizationId_idx" ON "ActionEnAttente"("organizationId");
CREATE INDEX "AuditLog_organizationId_idx" ON "AuditLog"("organizationId");
CREATE INDEX "PushAbonnement_organizationId_idx" ON "PushAbonnement"("organizationId");
CREATE INDEX "ScheduledJob_organizationId_idx" ON "ScheduledJob"("organizationId");

ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduledJob" ADD CONSTRAINT "ScheduledJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AppSetting" ADD CONSTRAINT "AppSetting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushAbonnement" ADD CONSTRAINT "PushAbonnement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActionEnAttente" ADD CONSTRAINT "ActionEnAttente_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
