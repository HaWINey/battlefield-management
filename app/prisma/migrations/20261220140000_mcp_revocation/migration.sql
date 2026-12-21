-- Révocation CIBLÉE des jetons du connecteur Claude (MCP) — audit 2e organisation, lot 9 (ISO-MCP-JETON-09).
-- ADDITIVE : deux colonnes nullables, aucune donnée touchée. Un jeton (accès, renouvellement, code) émis AVANT la date
-- est refusé (lib/mcp/oauth.ts) : sur Membership = les jetons d'un utilisateur dans une compagnie ; sur Organization =
-- tous les jetons de la compagnie. NULL (défaut) = rien de révoqué : comportement d'avant pour tout le monde.
-- Retour :
--   ALTER TABLE "Membership" DROP COLUMN IF EXISTS "mcpRevoqueLe";
--   ALTER TABLE "Organization" DROP COLUMN IF EXISTS "mcpRevoqueLe";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261220140000_mcp_revocation';
ALTER TABLE "Membership" ADD COLUMN "mcpRevoqueLe" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN "mcpRevoqueLe" TIMESTAMP(3);
