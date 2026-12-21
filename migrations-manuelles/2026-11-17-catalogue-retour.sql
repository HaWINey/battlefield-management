-- Retour du chantier « catalogue » (liens produit ↔ matériau par organisation, module 13 R11) : défait SEULEMENT la
-- migration 20261117020000_liens_produits_par_org (table "MaterialProductLink").
-- À passer AVANT de remettre l'image d'avant (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-17-catalogue-retour.sql
--
-- Pertes : AUCUNE pour Exemple. Les liens de Exemple (créés, modifiés ou supprimés depuis la bascule) sont d'abord RECOPIÉS dans
-- l'ancienne colonne "ProductListing"."materialId" / "facteurConversion" (seule lue par l'image d'avant), pour que l'image
-- d'avant voie exactement les liens du moment. Liens d'une AUTRE organisation : l'ancien modèle ne peut pas les porter
-- (un seul matériau par produit) → le script les LISTE et REFUSE s'il en existe (décision à prendre avec l'admin).
-- Le catalogue d'estimation copié dans une organisation créée depuis (code seulement, aucune migration) reste en place.
\set ON_ERROR_STOP 1
BEGIN;

SELECT l."organizationId", count(*) AS "liens_autre_organisation"
FROM "MaterialProductLink" l JOIN "Organization" o ON o."id" = l."organizationId"
WHERE NOT o."estOperateur" GROUP BY 1;

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM "MaterialProductLink" l JOIN "Organization" o ON o."id" = l."organizationId" WHERE NOT o."estOperateur";
  IF n > 0 THEN
    RAISE EXCEPTION 'Retour refusé : % lien(s) produit d''une organisation autre que l''opératrice (liste ci-dessus). Rien n''a été fait.', n;
  END IF;
END $$;

-- 1) Liens de l'opératrice supprimés depuis la bascule : l'ancienne colonne les oublie aussi.
UPDATE "ProductListing" pl SET "materialId" = NULL, "facteurConversion" = NULL
WHERE pl."materialId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "MaterialProductLink" l WHERE l."productListingId" = pl."id");
-- 2) Liens actuels (créés ou modifiés depuis la bascule) recopiés dans l'ancienne colonne.
UPDATE "ProductListing" pl SET "materialId" = l."materialId", "facteurConversion" = l."facteurConversion"
FROM "MaterialProductLink" l
WHERE l."productListingId" = pl."id"
  AND (pl."materialId" IS DISTINCT FROM l."materialId" OR pl."facteurConversion" IS DISTINCT FROM l."facteurConversion");

DROP TABLE "MaterialProductLink";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261117020000_liens_produits_par_org';

COMMIT;
