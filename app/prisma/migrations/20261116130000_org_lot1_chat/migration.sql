-- Étape 7, lot 1 (chat interne et pastilles) : organizationId sur 7 tables, règle R1 en 3 temps.
-- Une seule migration (une seule transaction Postgres) : tables minuscules en prod au 2026-11-16
-- (ChatCanal 2, ChatMembre 4, ChatMessage 26, ChatPieceJointe 11, ChatReaction 1, ChatMention 0,
-- VueSection 8 lignes) → verrous de quelques millisecondes. Des migrations séparées n'apporteraient
-- rien : l'ancienne image refuse de démarrer sur une base migrée (contrôle d'écart de l'entrypoint),
-- les 3 temps ne peuvent donc pas être déployés dans des versions distinctes sans défaut provisoire.
-- Dépend de 20261115213517_organisation (ligne « org_principale »).

-- (a) colonnes nullables
ALTER TABLE "ChatCanal"       ADD COLUMN "organizationId" TEXT;
ALTER TABLE "ChatMembre"      ADD COLUMN "organizationId" TEXT;
ALTER TABLE "ChatMessage"     ADD COLUMN "organizationId" TEXT;
ALTER TABLE "ChatPieceJointe" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "ChatReaction"    ADD COLUMN "organizationId" TEXT;
ALTER TABLE "ChatMention"     ADD COLUMN "organizationId" TEXT;
ALTER TABLE "VueSection"      ADD COLUMN "organizationId" TEXT;

-- (b) backfill : tout l'existant appartient à Exemple
UPDATE "ChatCanal"       SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "ChatMembre"      SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "ChatMessage"     SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "ChatPieceJointe" SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "ChatReaction"    SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "ChatMention"     SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;
UPDATE "VueSection"      SET "organizationId" = 'org_principale' WHERE "organizationId" IS NULL;

-- (c) NOT NULL + clés étrangères + index ; clé primaire de VueSection composite avec l'organisation
ALTER TABLE "ChatCanal"       ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "ChatMembre"      ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "ChatMessage"     ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "ChatPieceJointe" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "ChatReaction"    ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "ChatMention"     ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "VueSection"      ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "VueSection" DROP CONSTRAINT "VueSection_pkey",
ADD CONSTRAINT "VueSection_pkey" PRIMARY KEY ("organizationId", "userId", "cle");

-- DropIndex
DROP INDEX "ChatCanal_type_idx";

-- CreateIndex
CREATE INDEX "ChatCanal_organizationId_type_idx" ON "ChatCanal"("organizationId", "type");
CREATE INDEX "ChatMembre_organizationId_idx" ON "ChatMembre"("organizationId");
CREATE INDEX "ChatMention_organizationId_idx" ON "ChatMention"("organizationId");
CREATE INDEX "ChatMessage_organizationId_idx" ON "ChatMessage"("organizationId");
CREATE INDEX "ChatPieceJointe_organizationId_idx" ON "ChatPieceJointe"("organizationId");
CREATE INDEX "ChatReaction_organizationId_idx" ON "ChatReaction"("organizationId");
CREATE INDEX "VueSection_userId_idx" ON "VueSection"("userId");

-- AddForeignKey
ALTER TABLE "ChatCanal" ADD CONSTRAINT "ChatCanal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMembre" ADD CONSTRAINT "ChatMembre_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPieceJointe" ADD CONSTRAINT "ChatPieceJointe_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatReaction" ADD CONSTRAINT "ChatReaction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMention" ADD CONSTRAINT "ChatMention_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VueSection" ADD CONSTRAINT "VueSection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Retour (aucune donnée perdue : la colonne ne vaut que 'org_principale' tant qu'une 2e organisation n'existe pas) :
--   ALTER TABLE "VueSection" DROP CONSTRAINT "VueSection_pkey", ADD CONSTRAINT "VueSection_pkey" PRIMARY KEY ("userId", "cle");
--   ALTER TABLE "VueSection" DROP COLUMN "organizationId"; DROP INDEX "VueSection_userId_idx";
--   ALTER TABLE "ChatCanal" DROP COLUMN "organizationId"; CREATE INDEX "ChatCanal_type_idx" ON "ChatCanal"("type");
--   ALTER TABLE "ChatMembre" DROP COLUMN "organizationId"; ALTER TABLE "ChatMessage" DROP COLUMN "organizationId";
--   ALTER TABLE "ChatPieceJointe" DROP COLUMN "organizationId"; ALTER TABLE "ChatReaction" DROP COLUMN "organizationId";
--   ALTER TABLE "ChatMention" DROP COLUMN "organizationId";
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261116130000_org_lot1_chat';
