-- Retour du chantier « plans » (module 13 T13.3–T13.4 : plans, surcharges d'accès, quotas) : défait SEULEMENT la
-- migration 20261117110000_plans_quotas (tables "Plan", "OrganizationEntitlement", "StorageUsage", "CompteurUsage",
-- colonne "Organization"."planId").
-- À passer AVANT de remettre l'image d'avant (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-17-plans-retour.sql
--
-- Pertes : AUCUNE pour Exemple (plan OPERATEUR, aucune surcharge, aucun compteur, aucune ligne de stockage : rien n'est écrit
-- pour une organisation sans limite). Pour les AUTRES organisations : leurs surcharges (accès accordés ou retirés par l'admin),
-- compteurs du jour/mois et stockage mesuré disparaissent (recalculables) ; les plans créés dans la console aussi.
-- Le script AFFICHE ces lignes avant de les retirer (à recopier si l'admin veut les garder). La table "FeatureFlag" n'a
-- jamais été touchée : l'image d'avant la relit telle quelle (l'interrupteur des modules de /admin/entreprise revient).
\set ON_ERROR_STOP 1
BEGIN;

SELECT e."organizationId", e.cle, e.valeur, e.motif FROM "OrganizationEntitlement" e ORDER BY 1, 2;
SELECT p.code, p.nom, p.illimite, (SELECT count(*) FROM "Organization" o WHERE o."planId" = p.id) AS organisations FROM "Plan" p ORDER BY 1;

DROP TABLE "CompteurUsage";
DROP TABLE "StorageUsage";
DROP TABLE "OrganizationEntitlement";
ALTER TABLE "Organization" DROP CONSTRAINT "Organization_planId_fkey";
ALTER TABLE "Organization" DROP COLUMN "planId";
DROP TABLE "Plan";

DELETE FROM "_prisma_migrations" WHERE migration_name = '20261117110000_plans_quotas';
COMMIT;
