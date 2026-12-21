-- RETOUR EN ARRIÈRE du portail des sous-traitants : remet la base dans l'état d'AVANT la migration
-- 20261110200000_portail_sous_traitants, pour que l'image précédente démarre (contrôle d'écart vert).
--
-- ⚠ Efface les données propres au portail : attributions, déclarations, liens d'activation, pièces de
-- conformité (les FICHIERS restent dans Fichiers), signalements, comptes SOUS_TRAITANT, et le lien
-- « sous-traitant » des tâches / dossiers / documents. Le journal (AuditLog) est GARDÉ : ses entrées
-- « Portail » passent sous l'entité SOUS_TRAITANT. Faire un pg_dump juste avant.
-- Lancer avec : docker exec -i crm-postgres psql -v ON_ERROR_STOP=1 -U crm crm < retour-portail.sql
BEGIN;

-- 1. Vues et rôle de lecture du portail
DROP SCHEMA IF EXISTS portail CASCADE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_portail') THEN
    EXECUTE 'DROP OWNED BY crm_portail';
    EXECUTE 'DROP ROLE crm_portail';
  END IF;
END $$;

-- 2. Comptes du portail (le journal garde leurs actions : AuditLog.userId passe à NULL)
DELETE FROM "User" WHERE role = 'SOUS_TRAITANT';
UPDATE "AuditLog" SET "entityType" = 'SOUS_TRAITANT' WHERE "entityType" = 'PORTAIL_SOUS_TRAITANT';

-- 3. Tables du portail
DROP TABLE "SignalementMessage", "SignalementChantier", "ConformiteSousTraitant", "JetonActivation",
           "DeclarationAvancement", "AttributionSousTraitant";

-- 4. Colonnes ajoutées (leurs index et clés étrangères partent avec elles)
ALTER TABLE "Document"     DROP COLUMN "sousTraitantId";
ALTER TABLE "Folder"       DROP COLUMN "sousTraitantId";
ALTER TABLE "Project"      DROP COLUMN "dossierSousTraitantsId";
ALTER TABLE "ScheduleTask" DROP COLUMN "sousTraitantId";
ALTER TABLE "User"         DROP COLUMN "sousTraitantId";

-- 5. Types créés par la migration
DROP TYPE "StatutDeclaration", "TypeConformite", "StatutConformite", "StatutSignalement";

-- 6. Valeurs ajoutées aux énumérations (Postgres ne sait pas en retirer : on recrée le type)
ALTER TYPE "Role" RENAME TO "Role_avec_portail";
CREATE TYPE "Role" AS ENUM ('SUPERADMIN', 'ADMIN', 'OFFICE', 'FIELD');
ALTER TABLE "User" ALTER COLUMN role DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN role TYPE "Role" USING role::text::"Role";
ALTER TABLE "User" ALTER COLUMN role SET DEFAULT 'OFFICE';
DROP TYPE "Role_avec_portail";

ALTER TYPE "AuditEntity" RENAME TO "AuditEntity_avec_portail";
CREATE TYPE "AuditEntity" AS ENUM ('CLIENT', 'LEAD', 'PROJECT', 'QUOTE', 'TODO', 'SCHEDULE_TASK', 'USER', 'TIME_CLOCK',
  'INVOICE', 'SOUS_TRAITANT', 'CAMPAGNE', 'VEHICULE', 'REFERENCEMENT', 'FICHE_PIECE', 'FOURNISSEUR');
ALTER TABLE "AuditLog" ALTER COLUMN "entityType" TYPE "AuditEntity" USING "entityType"::text::"AuditEntity";
DROP TYPE "AuditEntity_avec_portail";

-- 7. La migration n'est plus « appliquée »
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261110200000_portail_sous_traitants';

COMMIT;
