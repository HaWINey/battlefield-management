-- Paufinage 2026-11-16 : le plan BETA exclut les fonctions qui envoient ou montrent encore au nom de Exemple
-- (lib/acces/fonctions.ts, EXCLUES_BETA). DONNÉES seulement (aucun schéma) ; le plan OPERATEUR (Exemple) n'est pas touché.
-- Retour : migrations-manuelles/2026-11-17-beta-sans-envois-operatrice-retour.sql
UPDATE "Plan"
SET features = features || '{"textos": false, "avis_google": false, "infolettre": false, "publications_sociales": false, "referencement_partenaires": false, "demandes_prix_sous_traitants": false, "demandes_prix_fournisseurs": false, "site_web": false, "scraping_produits_quincailleries": false}'::jsonb,
    "updatedAt" = now()
WHERE code = 'BETA';
