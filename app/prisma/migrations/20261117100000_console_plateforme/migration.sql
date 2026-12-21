-- Module 13 — console de la plateforme (T13.2, T13.6, T13.10). MIGRATION ADDITIVE : aucune donnée modifiée ni perdue.
--  - User.platformRole (null pour tous : l'attribution à l'admin se fait à part, migrations-manuelles/2026-11-17-platform-role.sql) ;
--  - Organization.statut (ACTIVE par défaut : Exemple et toute organisation existante = ACTIVE), finEssaiLe, notesInternes ;
--  - WaitlistEntry : approuveeLe, refuseeLe, orgCreeeId (inscriptions bêta approuvées depuis la console) ;
--  - AuditEntity.SESSION_SUPPORT (sessions support visibles par l'entreprise dans son journal) ;
--  - tables de la PLATEFORME PlatformAccessLog (IMMUABLE : trigger), PlatformSession, Annonce. Aucune n'a de colonne
--    « organizationId » (l'entreprise visée = orgCibleId) : hors RLS par organisation, invisibles pour mcp_readonly.
-- Retour : migrations-manuelles/2026-11-17-console-retour.sql.

-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('SUPER_ADMIN', 'SUPPORT');

-- CreateEnum
CREATE TYPE "StatutOrganisation" AS ENUM ('ESSAI', 'ACTIVE', 'SUSPENDUE', 'FERMEE');

-- CreateEnum
CREATE TYPE "TypeSessionPlateforme" AS ENUM ('CONFORMITE', 'SUPPORT');

-- CreateEnum
CREATE TYPE "NiveauAnnonce" AS ENUM ('INFO', 'ATTENTION');

-- AlterEnum
ALTER TYPE "AuditEntity" ADD VALUE 'SESSION_SUPPORT';

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "finEssaiLe" TIMESTAMP(3),
ADD COLUMN     "notesInternes" TEXT,
ADD COLUMN     "statut" "StatutOrganisation" NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "platformRole" "PlatformRole";

-- AlterTable
ALTER TABLE "WaitlistEntry" ADD COLUMN     "approuveeLe" TIMESTAMP(3),
ADD COLUMN     "orgCreeeId" TEXT,
ADD COLUMN     "refuseeLe" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PlatformAccessLog" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "adminNom" TEXT NOT NULL,
    "orgCibleId" TEXT,
    "ressource" TEXT NOT NULL,
    "ressourceId" TEXT,
    "action" TEXT NOT NULL,
    "motif" TEXT,
    "details" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSession" (
    "id" TEXT NOT NULL,
    "type" "TypeSessionPlateforme" NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "orgCibleId" TEXT,
    "cibleUserId" TEXT,
    "motif" TEXT NOT NULL,
    "lectureSeule" BOOLEAN NOT NULL DEFAULT true,
    "debutLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expireLe" TIMESTAMP(3) NOT NULL,
    "finLe" TIMESTAMP(3),
    "ip" TEXT,

    CONSTRAINT "PlatformSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Annonce" (
    "id" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "niveau" "NiveauAnnonce" NOT NULL DEFAULT 'INFO',
    "orgCibleId" TEXT,
    "debutLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finLe" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "creeParId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Annonce_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlatformAccessLog_orgCibleId_createdAt_idx" ON "PlatformAccessLog"("orgCibleId", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformAccessLog_createdAt_idx" ON "PlatformAccessLog"("createdAt");

-- CreateIndex
CREATE INDEX "PlatformSession_adminUserId_type_idx" ON "PlatformSession"("adminUserId", "type");

-- CreateIndex
CREATE INDEX "Annonce_active_debutLe_idx" ON "Annonce"("active", "debutLe");

-- AddForeignKey
ALTER TABLE "Annonce" ADD CONSTRAINT "Annonce_orgCibleId_fkey" FOREIGN KEY ("orgCibleId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Journal de la plateforme IMMUABLE (R5) : ni modification ni suppression, même par le propriétaire des tables
-- (même garde-fou que le journal comptable, 20261115220000_journal_immuable).
CREATE OR REPLACE FUNCTION platform_access_log_immuable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Journal de la plateforme immuable : % interdit', TG_OP USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER platform_access_log_immuable BEFORE UPDATE OR DELETE ON "PlatformAccessLog"
  FOR EACH ROW EXECUTE FUNCTION platform_access_log_immuable();
CREATE TRIGGER platform_access_log_immuable_truncate BEFORE TRUNCATE ON "PlatformAccessLog"
  FOR EACH STATEMENT EXECUTE FUNCTION platform_access_log_immuable();

-- requete_sql (MCP, rôle mcp_readonly) : les tables de la plateforme ne sont jamais lisibles par un agent IA.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_readonly') THEN
    REVOKE ALL ON TABLE "PlatformAccessLog", "PlatformSession", "Annonce" FROM mcp_readonly;
  END IF;
END $$;
