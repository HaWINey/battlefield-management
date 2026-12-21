-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Module 13 R5 — TRANSFERT du rôle de plateforme SUPER_ADMIN à un autre compte (un seul SUPER_ADMIN à la fois).
-- Décision de l'admin (2026-11-16) : le compte de la plateforme (info@crm.example.com) gère la console ; le compte
-- personnel de l'admin reste SUPERADMIN de Exemple. Aucune adresse ici : l'id du NOUVEAU titulaire en paramètre psql.
--
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 -v uid=<id du nouveau compte> \
--     < migrations-manuelles/2026-11-17-platform-role-transfert.sql
--
-- Refuse : compte inconnu ou inactif, 2FA non active. En UNE transaction : l'ancien titulaire perd le rôle, le nouveau l'a.
-- Retour : relancer ce fichier avec l'id de l'ancien titulaire.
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
BEGIN
  SELECT id, active INTO u FROM "User" WHERE id = current_setting('crm.uid_plateforme');
  IF NOT FOUND THEN RAISE EXCEPTION 'Compte introuvable : %', current_setting('crm.uid_plateforme'); END IF;
  IF NOT u.active THEN RAISE EXCEPTION 'Compte inactif.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "UserTwoFactor" WHERE "userId" = u.id AND "actifDepuis" IS NOT NULL) THEN
    RAISE EXCEPTION 'La 2FA de ce compte n''est pas active (la console l''exige) : l''activer d''abord sur /securite.';
  END IF;
  UPDATE "User" SET "platformRole" = NULL, "updatedAt" = now() WHERE "platformRole" = 'SUPER_ADMIN' AND id <> u.id;
  UPDATE "User" SET "platformRole" = 'SUPER_ADMIN', "updatedAt" = now() WHERE id = u.id;
END $$;
COMMIT;
\echo '✓ SUPER_ADMIN de la plateforme transféré. Le nouveau titulaire se reconnecte pour ouvrir la console (/admin).'
