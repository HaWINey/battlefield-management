-- Retour de la migration 20261201180000_contrat_garantie (plan 22 : contrat d'entreprise et garantie par soumission).
-- À lancer AVANT de remettre une image d'avant la migration (elle refuserait de démarrer sur la base migrée).
-- Perte : modèles de contrat, choix de clauses, lignes de garantie, préférences de garantie, CONTRATS SIGNÉS (les PDF
--         combinés restent au stockage et dans Document). Project.termineLe (vidéothèque) est gardé.
-- La valeur 'CONTRAT' de l'enum "DocCategorie" est retirée : les documents de cette catégorie repassent à AUTRE.
BEGIN;
DROP TABLE IF EXISTS "ContratSigne";
DROP TABLE IF EXISTS "GarantiePreference";
DROP TABLE IF EXISTS "GarantieContrat";
DROP TABLE IF EXISTS "ContratSoumission";
DROP TABLE IF EXISTS "ContratClause";
DROP TABLE IF EXISTS "ContratModele";
-- Project.termineLe appartient à la vidéothèque (20261201040412) : on n'y touche pas.
-- La vue portail.envoi lit Document.categorie : on garde sa définition, on la retire le temps du changement de type,
-- puis on la recrée à l'identique (security_barrier, lecture pour crm_portail).
CREATE TEMP TABLE _vue_envoi ON COMMIT DROP AS SELECT pg_get_viewdef('portail.envoi'::regclass, true) AS def;
DROP VIEW portail.envoi;
UPDATE "Document" SET "categorie" = 'AUTRE' WHERE "categorie"::text = 'CONTRAT';
UPDATE "PartageFichier" SET "categorie" = NULL WHERE "categorie"::text = 'CONTRAT';
ALTER TABLE "Document" ALTER COLUMN "categorie" DROP DEFAULT;
ALTER TYPE "DocCategorie" RENAME TO "DocCategorie_retour";
CREATE TYPE "DocCategorie" AS ENUM ('FACTURE', 'SOUMISSION', 'RAPPORT', 'PHOTO', 'AUTRE');
ALTER TABLE "Document" ALTER COLUMN "categorie" TYPE "DocCategorie" USING "categorie"::text::"DocCategorie";
ALTER TABLE "Document" ALTER COLUMN "categorie" SET DEFAULT 'AUTRE';
ALTER TABLE "PartageFichier" ALTER COLUMN "categorie" TYPE "DocCategorie" USING "categorie"::text::"DocCategorie";
DROP TYPE "DocCategorie_retour";
DO $$ BEGIN EXECUTE 'CREATE VIEW portail.envoi WITH (security_barrier) AS ' || (SELECT def FROM _vue_envoi); END $$;
GRANT SELECT ON portail.envoi TO crm_portail;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261201180000_contrat_garantie';
COMMIT;
