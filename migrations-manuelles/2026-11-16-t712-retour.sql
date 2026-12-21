-- Retour T7.12 : retire la colonne ajoutée (aucune autre donnée touchée) et l'inscription de la migration.
BEGIN;
ALTER TABLE "Account" DROP COLUMN IF EXISTS "intercompagnie";
DELETE FROM _prisma_migrations WHERE migration_name = '20261116210000_compte_intercompagnie';
COMMIT;
