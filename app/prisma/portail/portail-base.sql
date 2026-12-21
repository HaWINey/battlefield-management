-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Portail des sous-traitants — schéma « portail » (VUES en lecture seule) + rôle Postgres crm_portail.
--
-- NE FAIT PARTIE D'AUCUNE MIGRATION PRISMA : appliqué à part, par scripts/portail-base.sh, et sur la
-- vraie base SEULEMENT au moment de la mise en ligne, sur feu vert de l'admin (décision du 2026-11-10).
--
-- Principe (défense en profondeur) :
--   1. crm_portail ne lit QUE ces vues : aucune table du schéma public ne lui est accordée.
--   2. Chaque vue ne contient QUE des colonnes en liste blanche (jamais budget, prix internes,
--      marges, heures ou quantités prévues, notes internes).
--   3. Chaque vue filtre ELLE-MÊME sur le compte connecté : l'application pose
--      portail.uid (compte) puis portail.st (sous-traitant) dans la transaction (set_config local).
--      Variable absente = AUCUNE ligne. Une requête qui « oublie » un filtre ne voit donc rien
--      d'un autre sous-traitant ni d'un projet non attitré.
--   4. Rôle en lecture seule par défaut (default_transaction_read_only), délai max 10 s.
--
-- Idempotent : le schéma portail (qui ne contient QUE ces vues, aucune donnée) est recréé à chaque
-- passage. Les tables du schéma public ne sont jamais touchées.
-- Mot de passe : lu dans la variable d'environnement PORTAIL_MDP (\getenv), jamais écrit ici.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
\set ON_ERROR_STOP on
\getenv mdp PORTAIL_MDP
\if :{?mdp}
\else
  \echo '✗ PORTAIL_MDP absent : rien n''est fait.'
  \quit
\endif

BEGIN;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_portail') THEN
    CREATE ROLE crm_portail;
  END IF;
END $$;
ALTER ROLE crm_portail WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10 PASSWORD :'mdp';
ALTER ROLE crm_portail SET default_transaction_read_only = on;
ALTER ROLE crm_portail SET statement_timeout = '10s';

DROP SCHEMA IF EXISTS portail CASCADE;
CREATE SCHEMA portail;
REVOKE ALL ON SCHEMA portail FROM PUBLIC;

-- Maintenant en UTC (les colonnes Prisma sont des TIMESTAMP sans fuseau, en UTC).
CREATE FUNCTION portail.maintenant() RETURNS timestamp LANGUAGE sql STABLE AS $f$ SELECT now() AT TIME ZONE 'UTC' $f$;

-- ── Le compte connecté (portail.uid) ───────────────────────────────────────────────────────────
CREATE VIEW portail.compte WITH (security_barrier) AS
  SELECT u.id, u.name AS nom, u.email AS courriel, u.active AS actif, u."sousTraitantId" AS sous_traitant_id
  FROM public."User" u
  WHERE u.role = 'SOUS_TRAITANT' AND u.id = current_setting('portail.uid', true);

-- ── Le sous-traitant représenté (portail.st) ───────────────────────────────────────────────────
CREATE VIEW portail.sous_traitant WITH (security_barrier) AS
  SELECT s.id, s.nom, s."contactNom" AS contact, s.specialite
  FROM public."SousTraitant" s
  WHERE s.id = current_setting('portail.st', true);

-- ── Attributions ACTIVES (non retirées, dans la période) ───────────────────────────────────────
CREATE VIEW portail.attribution WITH (security_barrier) AS
  SELECT a.id, a."projectId" AS projet_id, a."debutAcces" AS debut, a."finAcces" AS fin
  FROM public."AttributionSousTraitant" a
  WHERE a."sousTraitantId" = current_setting('portail.st', true)
    AND a."retireLe" IS NULL
    AND a."debutAcces" <= portail.maintenant()
    AND (a."finAcces" IS NULL OR a."finAcces" > portail.maintenant());

-- ── Projets attitrés : adresse, ville, dates, heure d'arrivée. JAMAIS budget ni client. ───────
-- nom = nom NEUTRE « Chantier <numéro ou 6 derniers caractères de l'id> · <ville> » (L1-06) : le nom du projet
-- (= titre du lead, souvent le nom du client ou « Lead +1418… ») n'est JAMAIS exposé. Même formule que
-- FORMULE_SQL_NOM_CHANTIER dans src/lib/portail/nom-chantier.ts (test nom-chantier.test.ts).
CREATE VIEW portail.projet WITH (security_barrier) AS
  SELECT p.id, 'Chantier ' || coalesce(nullif(btrim(p.numero), ''), upper(right(p.id, 6))) || coalesce(' · ' || nullif(btrim(p.city), ''), '') AS nom, p.address AS adresse, p.city AS ville, p."dateDebut" AS date_debut,
         p."dateFin" AS date_fin, p."heureArrivee" AS heure_arrivee, p.status::text AS statut,
         p."dossierSousTraitantsId" AS dossier_id
  FROM public."Project" p
  WHERE p.id IN (SELECT projet_id FROM portail.attribution);

-- ── SES tâches. JAMAIS heuresPrevues, quantitePrevue, quantiteRealisee, facteurs. ──────────────
CREATE VIEW portail.tache WITH (security_barrier) AS
  SELECT t.id, t."projectId" AS projet_id, t.nom, t."dateDebut" AS date_debut, t."dateFin" AS date_fin,
         t.progression, t."isMilestone" AS jalon, t.ordre
  FROM public."ScheduleTask" t
  WHERE t."sousTraitantId" = current_setting('portail.st', true)
    AND t."projectId" IN (SELECT id FROM portail.projet);

-- ── Tâches qui précèdent les siennes : nom, fin prévue, faite ou non. Rien d'autre. ────────────
CREATE VIEW portail.tache_precedente WITH (security_barrier) AS
  SELECT d."successorId" AS tache_id, p.nom, p."dateFin" AS date_fin, (p.progression >= 100) AS faite
  FROM public."TaskDependency" d
  JOIN public."ScheduleTask" p ON p.id = d."predecessorId"
  WHERE d."successorId" IN (SELECT id FROM portail.tache);

-- ── Dossier attitré de chaque projet + ses sous-dossiers (seule source de documents) ──────────
-- Audit 2e organisation (C4) : le dossier attitré et chaque sous-dossier sont de la MÊME organisation que le projet
-- (un dossier d'une autre compagnie rattaché par son id n'entre jamais dans l'arbre).
CREATE VIEW portail.dossier WITH (security_barrier) AS
  WITH RECURSIVE arbre AS (
    SELECT f.id, f.nom, f."parentId" AS parent_id, pr.id AS projet_id, 0 AS profondeur, f."organizationId" AS org
    FROM public."Folder" f JOIN portail.projet pr ON pr.dossier_id = f.id
    JOIN public."Project" po ON po.id = pr.id AND po."organizationId" = f."organizationId"
    UNION ALL
    SELECT c.id, c.nom, c."parentId", a.projet_id, a.profondeur + 1, a.org
    FROM public."Folder" c JOIN arbre a ON c."parentId" = a.id AND c."organizationId" = a.org
    WHERE a.profondeur < 10
  )
  SELECT id, nom, parent_id, projet_id, profondeur FROM arbre;

-- Nom d'un document : tel quel, SAUF s'il contient le nom du projet (= titre du lead, souvent le nom du client), son
-- dernier mot (nom de famille, 4 lettres et plus) ou les 7 derniers chiffres d'un numéro qu'il contient (« Lead +1418… »)
-- → « Document <n°> » + extension (L1-06). La vue lit Project.name pour comparer, sans jamais l'exposer.
CREATE VIEW portail.document WITH (security_barrier) AS
  SELECT d.id,
         CASE WHEN (length(n.projet) >= 4 AND position(n.projet IN n.doc) > 0)
                OR (n.projet LIKE '% %' AND length(regexp_replace(n.projet, '^.* ', '')) >= 4
                    AND position(' ' || regexp_replace(n.projet, '^.* ', '') || ' ' IN n.doc) > 0)
                OR (length(n.chiffres_projet) >= 7 AND position(right(n.chiffres_projet, 7) IN n.chiffres_doc) > 0)
              THEN 'Document ' || row_number() OVER (PARTITION BY x.projet_id ORDER BY d."createdAt", d.id)
                   || coalesce(lower(substring(d.nom FROM '(\.[A-Za-z0-9]{1,5})$')), '')
              ELSE d.nom END AS nom,
         d.type, d.taille, d."createdAt" AS cree_le, d."cheminFichier" AS chemin,
         d."folderId" AS dossier_id, x.projet_id
  FROM public."Document" d
  JOIN portail.dossier x ON x.id = d."folderId"
  JOIN public."Project" pj ON pj.id = x.projet_id
  CROSS JOIN LATERAL (
    SELECT ' ' || btrim(regexp_replace(lower(d.nom), '[^[:alnum:]]+', ' ', 'g')) || ' ' AS doc,
           btrim(regexp_replace(lower(pj.name), '[^[:alnum:]]+', ' ', 'g')) AS projet,
           regexp_replace(d.nom, '[^0-9]', '', 'g') AS chiffres_doc,
           regexp_replace(pj.name, '[^0-9]', '', 'g') AS chiffres_projet
  ) n
  -- Audit 2e organisation (C4) : seulement les documents de la compagnie du projet (un Document d'une autre
  -- organisation rattaché au dossier attitré par son folderId n'est jamais servi au portail).
  WHERE d."organizationId" = pj."organizationId";

-- ── Fiches de mesures du projet, AVEC l'état de chaque mesure et les variantes. ────────────────
-- Les champs de texte libre (notes des fiches, murs, éléments, variantes) sont EXCLUS : ils sont
-- internes et peuvent contenir n'importe quoi.
-- nom = le TYPE de pièce (L1-06) : le nom de la fiche est un texte libre qui peut contenir le nom du client ;
-- le portail affiche le libellé du type (libellesFichesPubliques, src/lib/portail/nom-chantier.ts).
CREATE VIEW portail.fiche WITH (security_barrier) AS
  SELECT f.id, f."projectId" AS projet_id, f.type::text AS type, f.type::text AS nom,
         f."hauteurPlafondMm" AS hauteur_plafond_mm, f."hauteurPlafondEtat"::text AS hauteur_plafond_etat,
         f."mesureLe" AS mesure_le
  FROM public."FichePiece" f
  WHERE f."projectId" IN (SELECT id FROM portail.projet);

CREATE VIEW portail.mur WITH (security_barrier) AS
  SELECT m.id, m."ficheId" AS fiche_id, m.ordre, m.direction::text AS direction,
         m."longueurMm" AS longueur_mm, m."longueurEtat"::text AS longueur_etat, m.nom
  FROM public."MurPiece" m
  WHERE m."ficheId" IN (SELECT id FROM portail.fiche);

CREATE VIEW portail.element WITH (security_barrier) AS
  SELECT e.id, e."ficheId" AS fiche_id, e."varianteId" AS variante_id, e.type::text AS type, e.nom,
         e."murId" AS mur_id, e."positionMm" AS position_mm, e."positionEtat"::text AS position_etat,
         e.coin::text AS coin, e.relation::text AS relation, e."referenceId" AS reference_id,
         e."xMm" AS x_mm, e."yMm" AS y_mm, e."xyEtat"::text AS xy_etat, e.rotation,
         e."largeurMm" AS largeur_mm, e."largeurEtat"::text AS largeur_etat,
         e."profondeurMm" AS profondeur_mm, e."profondeurEtat"::text AS profondeur_etat,
         e."hauteurMm" AS hauteur_mm, e."hauteurEtat"::text AS hauteur_etat,
         e."hauteurSolMm" AS hauteur_sol_mm, e."hauteurSolEtat"::text AS hauteur_sol_etat
  FROM public."ElementPiece" e
  WHERE e."ficheId" IN (SELECT id FROM portail.fiche);

CREATE VIEW portail.variante WITH (security_barrier) AS
  SELECT v.id, v."ficheId" AS fiche_id, v.nom, v.ordre, v."partirDeZero" AS partir_de_zero,
         v."finiArmoires" AS fini_armoires, v."finiComptoir" AS fini_comptoir, v."finiPlancher" AS fini_plancher
  FROM public."VariantePiece" v
  WHERE v."ficheId" IN (SELECT id FROM portail.fiche);

CREATE VIEW portail.variante_mur_retire WITH (security_barrier) AS
  SELECT r."varianteId" AS variante_id, r."murId" AS mur_id
  FROM public."VarianteMurRetire" r
  WHERE r."varianteId" IN (SELECT id FROM portail.variante);

CREATE VIEW portail.variante_element_retire WITH (security_barrier) AS
  SELECT r."varianteId" AS variante_id, r."elementId" AS element_id
  FROM public."VarianteElementRetire" r
  WHERE r."varianteId" IN (SELECT id FROM portail.variante);

-- ── SES éléments de punch list (assignés à un de ses comptes, sur un projet attitré) ──────────
CREATE VIEW portail.punch WITH (security_barrier) AS
  SELECT i.id, i."projectId" AS projet_id, i.description, i.statut::text AS statut, i."createdAt" AS cree_le
  FROM public."PunchListItem" i
  WHERE i."projectId" IN (SELECT id FROM portail.projet)
    AND i."assignedToId" IN (SELECT u.id FROM public."User" u
                             WHERE u.role = 'SOUS_TRAITANT' AND u."sousTraitantId" = current_setting('portail.st', true));

-- ── SES déclarations d'avancement ─────────────────────────────────────────────────────────────
CREATE VIEW portail.declaration WITH (security_barrier) AS
  SELECT d.id, d."scheduleTaskId" AS tache_id, d.progression, d.terminee, d.note, d.statut::text AS statut,
         d."createdAt" AS cree_le, d."decideLe" AS decide_le, d."motifRefus" AS motif_refus
  FROM public."DeclarationAvancement" d
  WHERE d."sousTraitantId" = current_setting('portail.st', true)
    AND d."scheduleTaskId" IN (SELECT id FROM portail.tache);

-- ── SES photos envoyées : par CE compte, sur un projet attitré (attribution active) ───────────
-- Jamais celles d'un autre sous-traitant du chantier, ni d'un collègue, ni les photos internes de Exemple.
-- (2026-11-11 : + type et chemin pour les lui montrer ; filtre sur le compte qui les a envoyées.)
CREATE VIEW portail.envoi WITH (security_barrier) AS
  SELECT d.id, d.nom, d."createdAt" AS cree_le, d."projectId" AS projet_id, d.type, d."cheminFichier" AS chemin
  FROM public."Document" d
  WHERE d."sousTraitantId" = current_setting('portail.st', true)
    AND d."uploadedById" = current_setting('portail.uid', true)
    AND d.categorie = 'PHOTO'
    AND d."projectId" IN (SELECT id FROM portail.projet);

-- ── SES pièces de conformité (sans le document, sans la vérification interne) ─────────────────
CREATE VIEW portail.conformite WITH (security_barrier) AS
  SELECT c.id, c.type::text AS type, c.numero, c.assureur, c."expireLe" AS expire_le, c.statut::text AS statut,
         c."motifRefus" AS motif_refus, c."createdAt" AS cree_le
  FROM public."ConformiteSousTraitant" c
  WHERE c."sousTraitantId" = current_setting('portail.st', true);

-- ── SES prix (jamais « préféré », jamais ceux des autres) ─────────────────────────────────────
CREATE VIEW portail.prix WITH (security_barrier) AS
  SELECT p.id, p.libelle, p.unite, p.prix, p."prixMin" AS prix_min, p."prixMax" AS prix_max, p.note,
         p.statut, p."createdAt" AS cree_le
  FROM public."PrixSousTraitant" p
  WHERE p."sousTraitantId" = current_setting('portail.st', true);

-- ── SES signalements et leurs messages ───────────────────────────────────────────────────────
CREATE VIEW portail.signalement WITH (security_barrier) AS
  SELECT s.id, s."projectId" AS projet_id, s.titre, s.statut::text AS statut, s."createdAt" AS cree_le,
         s."resoluLe" AS resolu_le
  FROM public."SignalementChantier" s
  WHERE s."sousTraitantId" = current_setting('portail.st', true)
    AND s."projectId" IN (SELECT id FROM portail.projet);

CREATE VIEW portail.signalement_message WITH (security_barrier) AS
  SELECT m.id, m."signalementId" AS signalement_id, m."deOperatrice" AS de_operatrice, m.texte, m."createdAt" AS cree_le
  FROM public."SignalementMessage" m
  WHERE m."signalementId" IN (SELECT id FROM portail.signalement);

-- ── Droits : USAGE du schéma portail + SELECT sur ses vues. Rien d'autre. ─────────────────────
GRANT USAGE ON SCHEMA portail TO crm_portail;
GRANT SELECT ON ALL TABLES IN SCHEMA portail TO crm_portail;
GRANT EXECUTE ON FUNCTION portail.maintenant() TO crm_portail;

COMMIT;
\echo '✓ Schéma portail et rôle crm_portail en place.'
