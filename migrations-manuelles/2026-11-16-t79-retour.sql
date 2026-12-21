-- Retour du ticket T7.9 de l'étape 7 (sélecteur d'organisation, création d'organisation, modèle de plan comptable) :
-- défait SEULEMENT la migration 20261116180000_account_template (table de la plateforme "AccountTemplate").
-- À passer AVANT de remettre l'image d'avant T7.9 (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-t79-retour.sql
--
-- Pertes : AUCUNE pour Exemple (la table ne contient qu'une copie de la structure de son plan comptable, sans soldes).
-- Organisations créées par l'écran /admin/organisations : le script les LISTE et REFUSE de s'exécuter s'il en existe
-- une autre que l'organisation opératrice (leurs comptes, taxes, séquences et Membership ne seraient plus créables
-- ni gérables par l'image d'avant ; décision à prendre avec l'admin : les garder ou les supprimer à la main).
-- Les sessions (JWT) émises par l'image T7.9 portent orgId : l'image d'avant l'ignore (aucun effet).
\set ON_ERROR_STOP 1
BEGIN;

SELECT "id", "nom", "createdAt" AS "autre_organisation_creee" FROM "Organization" WHERE NOT "estOperateur" ORDER BY "createdAt";

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM "Organization" WHERE NOT "estOperateur";
  IF n > 0 THEN
    RAISE EXCEPTION 'Retour T7.9 refusé : % organisation(s) autre(s) que l''opératrice (liste ci-dessus). Rien n''a été fait.', n;
  END IF;
END $$;

DROP TABLE "AccountTemplate";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261116180000_account_template';

COMMIT;
