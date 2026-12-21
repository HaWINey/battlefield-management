-- Retour du chantier « boîte courriel par organisation » (branche courriel-par-org) : AUCUNE migration.
-- Seule trace en base : les boîtes des organisations NON opératrices (AppSetting « gmail:boite », chiffrées).
-- L'image d'avant ne les lit pas ; les supprimer est facultatif (les entreprises devront reconnecter leur boîte).
-- La boîte de Exemple (« gmail:tokens » dans org_principale) n'est PAS touchée.
DELETE FROM "AppSetting" WHERE key = 'gmail:boite' AND "organizationId" <> 'org_principale';
