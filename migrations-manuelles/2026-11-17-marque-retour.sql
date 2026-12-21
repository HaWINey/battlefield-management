-- Retour du chantier « marque » (image de marque par organisation, module 13 T13.7–T13.9) : défait SEULEMENT la
-- migration 20261117120000_brand_kit (table "BrandKit").
-- À passer AVANT de remettre l'image d'avant (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-17-marque-retour.sql
--
-- Pertes : AUCUNE pour Exemple si sa marque n'a pas été modifiée depuis la bascule (la ligne de Exemple est celle que la
-- migration insère ; l'image d'avant code ces valeurs en dur). Le script LISTE et REFUSE si une organisation autre que
-- l'opératrice a une marque (elle serait perdue : décision à prendre avec l'admin), et AVERTIT si celle de Exemple a été validée
-- de nouveau depuis la migration (ses changements seraient perdus, l'image d'avant ne les lit pas de toute façon).
-- Les fichiers déposés (Documents du dossier « Image de marque ») restent en place, comme n'importe quel fichier.
\set ON_ERROR_STOP 1
BEGIN;

SELECT k."organizationId", k."couleurPrimaire", k."valideLe" FROM "BrandKit" k JOIN "Organization" o ON o."id" = k."organizationId" WHERE NOT o."estOperateur";

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM "BrandKit" k JOIN "Organization" o ON o."id" = k."organizationId" WHERE NOT o."estOperateur";
  IF n > 0 THEN
    RAISE EXCEPTION 'Retour refusé : % marque(s) d''une organisation autre que l''opératrice (liste ci-dessus). Rien n''a été fait.', n;
  END IF;
  IF EXISTS (SELECT 1 FROM "BrandKit" WHERE "id" <> 'brandkit_org_principale' OR "updatedAt" > "createdAt" + interval '1 second') THEN
    RAISE WARNING 'La marque de Exemple a été modifiée depuis la migration : ces changements sont abandonnés (l''image d''avant ne les lit pas).';
  END IF;
END $$;

DROP TABLE "BrandKit";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261117120000_brand_kit';

COMMIT;
