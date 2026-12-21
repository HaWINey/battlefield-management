-- Retour complet du lot 1 de l'étape 7 (multi-entreprise) : défait, dans l'ordre inverse,
--   20261116130000_org_lot1_chat (organizationId sur le chat et VueSection)
--   20261116120000_membership    (table Membership)
-- À passer AVANT de remettre l'image d'avant (sinon le contrôle d'écart de l'entrypoint refuse de démarrer).
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-org-lot1-retour.sql
--
-- Pertes :
--   - Chat et pastilles : AUCUNE pour Exemple (la colonne ne vaut que 'org_principale' tant qu'aucune autre
--     organisation n'existe). Si une autre organisation a écrit dans le chat, ses canaux (et en cascade
--     membres, messages, pièces jointes [liens seulement, les Document restent], réactions, mentions)
--     et ses VueSection sont SUPPRIMÉS : l'ancien schéma ne sait pas les séparer (clé primaire
--     (userId, cle) de VueSection en double sinon).
--   - Membership : la table entière (rôles par organisation). Rien n'est perdu pour Exemple : User.role
--     reste la source lue par l'app et Membership.role n'en est qu'une copie.
BEGIN;

-- ── 20261116130000_org_lot1_chat ──────────────────────────────────────────────────────────────
DELETE FROM "ChatCanal"  WHERE "organizationId" <> 'org_principale';
DELETE FROM "VueSection" WHERE "organizationId" <> 'org_principale';

ALTER TABLE "VueSection" DROP CONSTRAINT "VueSection_pkey";
-- DROP COLUMN emporte la clé étrangère et les index qui portent sur la colonne.
ALTER TABLE "VueSection"      DROP COLUMN "organizationId";
ALTER TABLE "VueSection"      ADD CONSTRAINT "VueSection_pkey" PRIMARY KEY ("userId", "cle");
DROP INDEX IF EXISTS "VueSection_userId_idx";

ALTER TABLE "ChatMention"     DROP COLUMN "organizationId";
ALTER TABLE "ChatReaction"    DROP COLUMN "organizationId";
ALTER TABLE "ChatPieceJointe" DROP COLUMN "organizationId";
ALTER TABLE "ChatMessage"     DROP COLUMN "organizationId";
ALTER TABLE "ChatMembre"      DROP COLUMN "organizationId";
ALTER TABLE "ChatCanal"       DROP COLUMN "organizationId";
CREATE INDEX "ChatCanal_type_idx" ON "ChatCanal"("type");

DELETE FROM "_prisma_migrations" WHERE migration_name = '20261116130000_org_lot1_chat';

-- ── 20261116120000_membership ─────────────────────────────────────────────────────────────────
DROP TABLE IF EXISTS "Membership";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261116120000_membership';

COMMIT;
