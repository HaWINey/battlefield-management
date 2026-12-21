-- Retour du lot 5 de l'étape 7 (multi-entreprise) : défait SEULEMENT la migration
--   20261116170000_org_lot5_crm_marketing (organizationId sur 34 tables du CRM, des soumissions et du marketing)
-- dans l'ordre inverse. Les lots 1 à 4 restent : leurs retours sont à passer APRÈS celui-ci si on recule plus loin.
-- À passer AVANT de remettre l'image d'avant le lot 5 (sinon le contrôle d'écart de l'entrypoint refuse de démarrer) :
--   docker exec -i crm-postgres psql -U crm -d crm -v ON_ERROR_STOP=1 < migrations-manuelles/2026-11-16-org-lot5-retour.sql
-- Vues du portail : portail.fiche/mur/element/variante* lisent les tables des fiches par colonnes explicites,
-- jamais organizationId → DROP COLUMN passe, vues valides, rien à relancer (portail-base.sh reste idempotent).
--
-- Pertes : AUCUNE. Le script REFUSE de s'exécuter (exception, rien n'est fait) si une ligne de ces 34 tables
-- appartient à une autre organisation que 'org_principale' : l'ancien schéma ne sait pas les séparer (Quote.numero,
-- Infolettre.numero, PermisSignal.numero… redeviendraient uniques globalement). Dans ce cas : décision avec l'admin
-- (exporter puis supprimer les lignes de l'autre organisation, ou ne pas reculer).
\set ON_ERROR_STOP 1
BEGIN;

DO $$
DECLARE t text; n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['Client', 'Contact', 'Lead', 'LeadMessage', 'Activity', 'Appointment', 'AvailabilityRule', 'Soumission', 'Quote', 'QuoteLineItem', 'Estimate', 'EstimateOption', 'EstimateLine', 'FichePiece', 'MurPiece', 'ElementPiece', 'VariantePiece', 'VarianteMurRetire', 'VarianteElementRetire', 'Campagne', 'CampagneDestinataire', 'CampagneEvenement', 'Infolettre', 'LeadEntreprise', 'ScrapeRun', 'PermisSignal', 'Referrer', 'ReferrerMessage', 'EntentePartenaire', 'AdInsight', 'ContentPost', 'SiteVue', 'VisualiseurRendu', 'VisualiseurDepense'] LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE "organizationId" <> %L', t, 'org_principale') INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION 'Retour du lot 5 refusé : % ligne(s) de "%" appartiennent à une autre organisation que org_principale.', n, t;
    END IF;
  END LOOP;
END $$;

-- (d) uniques composites (et clé primaire de VisualiseurDepense) retirées
ALTER TABLE "VisualiseurDepense" DROP CONSTRAINT "VisualiseurDepense_pkey";
DROP INDEX "VisualiseurRendu_organizationId_phoneE164_key";
DROP INDEX "Quote_organizationId_numero_key";
DROP INDEX "PermisSignal_organizationId_numero_key";
DROP INDEX "LeadEntreprise_organizationId_phone_key";
DROP INDEX "LeadEntreprise_organizationId_rbqLicense_key";
DROP INDEX "LeadEntreprise_organizationId_neq_key";
DROP INDEX "Infolettre_organizationId_numero_key";
DROP INDEX "AdInsight_organizationId_platform_date_campaignId_key";

-- (a)+(b)+(c) colonne, clé étrangère et index (DROP COLUMN : métadonnée, ni UPDATE ni trigger de ligne)
ALTER TABLE "VisualiseurDepense"    DROP COLUMN "organizationId";
ALTER TABLE "VisualiseurRendu"      DROP COLUMN "organizationId";
ALTER TABLE "SiteVue"               DROP COLUMN "organizationId";
ALTER TABLE "ContentPost"           DROP COLUMN "organizationId";
ALTER TABLE "AdInsight"             DROP COLUMN "organizationId";
ALTER TABLE "EntentePartenaire"     DROP COLUMN "organizationId";
ALTER TABLE "ReferrerMessage"       DROP COLUMN "organizationId";
ALTER TABLE "Referrer"              DROP COLUMN "organizationId";
ALTER TABLE "PermisSignal"          DROP COLUMN "organizationId";
ALTER TABLE "ScrapeRun"             DROP COLUMN "organizationId";
ALTER TABLE "LeadEntreprise"        DROP COLUMN "organizationId";
ALTER TABLE "Infolettre"            DROP COLUMN "organizationId";
ALTER TABLE "CampagneEvenement"     DROP COLUMN "organizationId";
ALTER TABLE "CampagneDestinataire"  DROP COLUMN "organizationId";
ALTER TABLE "Campagne"              DROP COLUMN "organizationId";
ALTER TABLE "VarianteElementRetire" DROP COLUMN "organizationId";
ALTER TABLE "VarianteMurRetire"     DROP COLUMN "organizationId";
ALTER TABLE "VariantePiece"         DROP COLUMN "organizationId";
ALTER TABLE "ElementPiece"          DROP COLUMN "organizationId";
ALTER TABLE "MurPiece"              DROP COLUMN "organizationId";
ALTER TABLE "FichePiece"            DROP COLUMN "organizationId";
ALTER TABLE "EstimateLine"          DROP COLUMN "organizationId";
ALTER TABLE "EstimateOption"        DROP COLUMN "organizationId";
ALTER TABLE "Estimate"              DROP COLUMN "organizationId";
ALTER TABLE "QuoteLineItem"         DROP COLUMN "organizationId";
ALTER TABLE "Quote"                 DROP COLUMN "organizationId";
ALTER TABLE "Soumission"            DROP COLUMN "organizationId";
ALTER TABLE "AvailabilityRule"      DROP COLUMN "organizationId";
ALTER TABLE "Appointment"           DROP COLUMN "organizationId";
ALTER TABLE "Activity"              DROP COLUMN "organizationId";
ALTER TABLE "LeadMessage"           DROP COLUMN "organizationId";
ALTER TABLE "Lead"                  DROP COLUMN "organizationId";
ALTER TABLE "Contact"               DROP COLUMN "organizationId";
ALTER TABLE "Client"                DROP COLUMN "organizationId";

-- uniques d'origine (les valeurs de Exemple sont restées uniques)
ALTER TABLE "VisualiseurDepense" ADD CONSTRAINT "VisualiseurDepense_pkey" PRIMARY KEY ("day");
CREATE UNIQUE INDEX "VisualiseurRendu_phoneE164_key" ON "VisualiseurRendu"("phoneE164");
CREATE UNIQUE INDEX "Quote_numero_key" ON "Quote"("numero");
CREATE UNIQUE INDEX "PermisSignal_numero_key" ON "PermisSignal"("numero");
CREATE UNIQUE INDEX "LeadEntreprise_neq_key" ON "LeadEntreprise"("neq");
CREATE UNIQUE INDEX "LeadEntreprise_rbqLicense_key" ON "LeadEntreprise"("rbqLicense");
CREATE UNIQUE INDEX "LeadEntreprise_phone_key" ON "LeadEntreprise"("phone");
CREATE UNIQUE INDEX "Infolettre_numero_key" ON "Infolettre"("numero");
CREATE UNIQUE INDEX "AdInsight_platform_date_campaignId_key" ON "AdInsight"("platform", "date", "campaignId");

DELETE FROM "_prisma_migrations" WHERE migration_name = '20261116170000_org_lot5_crm_marketing';

COMMIT;
