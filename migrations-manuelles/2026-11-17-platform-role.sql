-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Module 13 T13.2 — attribution du rôle de PLATEFORME SUPER_ADMIN à UN compte (celui de l'admin), par son id.
-- Aucune adresse courriel ici : l'id est passé en paramètre psql. NE FAIT PARTIE D'AUCUNE MIGRATION PRISMA.
-- Prérequis : migration 20261117100000_console_plateforme appliquée (colonne "User"."platformRole").
--
--   docker exec crm-postgres psql -U crm -d crm -Atc "SELECT id, name FROM \"User\" WHERE role = 'SUPERADMIN'"
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 -v uid=<id du compte> \
--     < migrations-manuelles/2026-11-17-platform-role.sql
--
-- Refuse : id absent ou inconnu, compte inactif, compte sans 2FA active (la console l'exige), et un 2e SUPER_ADMIN
-- (R5 : un seul compte a accès aux données de toutes les entreprises).
-- Effet : la console /admin s'ouvre pour ce compte ; /admin/organisations lui devient réservée (fin de la transition).
-- Retour : UPDATE "User" SET "platformRole" = NULL WHERE id = '<id>';
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
\set ON_ERROR_STOP on
\if :{?uid}
\else
  \echo '✗ id absent : relancer avec -v uid=... (rien n''est fait).'
  \quit
\endif

BEGIN;
SELECT set_config('crm.uid_plateforme', :'uid', true) AS _uid \gset
DO $$
DECLARE
  u record;
  autres integer;
BEGIN
  SELECT id, active, "platformRole" INTO u FROM "User" WHERE id = current_setting('crm.uid_plateforme');
  IF NOT FOUND THEN RAISE EXCEPTION 'Compte introuvable : %', current_setting('crm.uid_plateforme'); END IF;
  IF NOT u.active THEN RAISE EXCEPTION 'Compte inactif.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "UserTwoFactor" WHERE "userId" = u.id AND "actifDepuis" IS NOT NULL) THEN
    RAISE EXCEPTION 'La 2FA de ce compte n''est pas active (la console l''exige) : l''activer d''abord sur /securite.';
  END IF;
  SELECT count(*) INTO autres FROM "User" WHERE "platformRole" = 'SUPER_ADMIN' AND id <> u.id;
  IF autres > 0 THEN RAISE EXCEPTION 'Un autre compte est déjà SUPER_ADMIN de la plateforme (R5 : un seul).'; END IF;
  UPDATE "User" SET "platformRole" = 'SUPER_ADMIN', "updatedAt" = now() WHERE id = u.id;
END $$;
COMMIT;
\echo '✓ platformRole = SUPER_ADMIN posé. Se reconnecter pour ouvrir la console (/admin).'
