-- Plan 20 (2026-11-22) : la banque de Exemple est réservée à Alex Admin.
-- requete_sql (rôle mcp_readonly, Assistant IA / Jarvis) ne lit plus AUCUNE table bancaire, pour personne :
-- la banque se consulte par l'interface ou l'outil rapprochement_bancaire, qui vérifient l'utilisateur.
-- Les arguments et résultats des demandes d'approbation (qui peuvent contenir un relevé, un paiement) non plus.
-- Aucun changement de schéma. Retour : GRANT SELECT ON "BankAccount", "BankTransaction" TO mcp_readonly;
--   GRANT SELECT ("arguments", "resultat") ON "ActionEnAttente" TO mcp_readonly;  (si le GRANT de table a été retiré : GRANT SELECT ON "ActionEnAttente" TO mcp_readonly;)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_readonly') THEN
    REVOKE ALL ON TABLE "BankAccount", "BankTransaction" FROM mcp_readonly;
    -- Lecture de ActionEnAttente gardée, sauf les colonnes qui portent les données.
    REVOKE SELECT ON TABLE "ActionEnAttente" FROM mcp_readonly;
    GRANT SELECT ("id", "outil", "canal", "creeeParId", "creeeParNom", "statut", "erreur", "decideeParId", "decideeParNom",
                  "decideeLe", "createdAt", "updatedAt", "organizationId") ON TABLE "ActionEnAttente" TO mcp_readonly;
  END IF;
END $$;
