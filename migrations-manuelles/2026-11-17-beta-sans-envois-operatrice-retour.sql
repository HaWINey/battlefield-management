-- Retour de la migration 20261117140000_beta_sans_envois_operatrice (remet les 9 fonctions dans le plan BETA).
BEGIN;
UPDATE "Plan"
SET features = features || '{"textos": true, "avis_google": true, "infolettre": true, "publications_sociales": true, "referencement_partenaires": true, "demandes_prix_sous_traitants": true, "demandes_prix_fournisseurs": true, "site_web": true, "scraping_produits_quincailleries": true}'::jsonb,
    "updatedAt" = now()
WHERE code = 'BETA';
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261117140000_beta_sans_envois_operatrice';
COMMIT;
