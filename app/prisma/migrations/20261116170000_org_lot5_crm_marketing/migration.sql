-- Étape 7, lot 5 (CRM, leads, soumissions, marketing) : organizationId sur 34 tables, 9 uniques composites.
--
-- Volumes de prod au 2026-11-16 (SELECT count(*)) : Client 123, Contact 153, Lead 65, LeadMessage 270, Activity 19,
-- Appointment 1, AvailabilityRule 5, Soumission 24, Quote 65, QuoteLineItem 147, Estimate 9, EstimateOption 13,
-- EstimateLine 25, FichePiece 4, MurPiece 16, ElementPiece 14, VariantePiece 0, VarianteMurRetire 0,
-- VarianteElementRetire 0, Campagne 4, CampagneDestinataire 190, CampagneEvenement 235, Infolettre 2,
-- LeadEntreprise 153, ScrapeRun 7, PermisSignal 2084, Referrer 1112, ReferrerMessage 1401, EntentePartenaire 19,
-- AdInsight 33, ContentPost 0, SiteVue 469, VisualiseurRendu 5, VisualiseurDepense 3 (≈ 6 650 lignes).
-- Aucun trigger sur ces tables. Verrous de quelques ms (PermisSignal, ReferrerMessage, Referrer : index uniques/FK).
--
-- Backfill SANS UPDATE (méthode des lots 3 et 4) :
--   ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale'  (défaut constant = métadonnée, aucune réécriture) ;
--   ALTER COLUMN "organizationId" DROP DEFAULT                    (les nouvelles lignes portent l'organisation).
-- Aucune ligne n'est modifiée ni supprimée ; les uniques globales sont remplacées par des uniques plus larges
-- (les valeurs existantes restent uniques) :
--   Quote (organizationId, numero), Infolettre (organizationId, numero), PermisSignal (organizationId, numero),
--   LeadEntreprise (organizationId, neq | rbqLicense | phone), VisualiseurRendu (organizationId, phoneE164),
--   AdInsight (organizationId, platform, date, campaignId), VisualiseurDepense : clé primaire (organizationId, day).
-- Restent GLOBALES (voulu) : SiteVue.id (identifiant aléatoire du navigateur), ReferrerMessage.providerId (identifiant
-- du fournisseur de courriel/texto) — la ligne trouvée donne l'organisation ; et celles qui passent par une ligne
-- déjà scopée : Estimate.quoteId, MurPiece (ficheId, ordre), VariantePiece (ficheId, ordre), VarianteMurRetire et
-- VarianteElementRetire (clés primaires).
-- Vues du portail (schéma portail) : portail.fiche, mur, element, variante, variante_mur_retire et
-- variante_element_retire lisent FichePiece, MurPiece, ElementPiece, VariantePiece, VarianteMurRetire et
-- VarianteElementRetire par colonnes EXPLICITES (jamais organizationId), filtrées par projet attitré : inchangées,
-- rien à relancer (portail-base.sh).
-- Dépend de 20261115213517_organisation (ligne « org_principale »).

-- (a)+(b) colonnes, existant = Exemple
ALTER TABLE "Client"                ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Contact"               ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Lead"                  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "LeadMessage"           ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Activity"              ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Appointment"           ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "AvailabilityRule"      ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Soumission"            ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Quote"                 ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "QuoteLineItem"         ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Estimate"              ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "EstimateOption"        ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "EstimateLine"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "FichePiece"            ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "MurPiece"              ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ElementPiece"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "VariantePiece"         ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "VarianteMurRetire"     ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "VarianteElementRetire" ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Campagne"              ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "CampagneDestinataire"  ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "CampagneEvenement"     ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Infolettre"            ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "LeadEntreprise"        ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ScrapeRun"             ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "PermisSignal"          ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "Referrer"              ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ReferrerMessage"       ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "EntentePartenaire"     ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "AdInsight"             ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "ContentPost"           ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "SiteVue"               ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "VisualiseurRendu"      ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';
ALTER TABLE "VisualiseurDepense"    ADD COLUMN "organizationId" TEXT NOT NULL DEFAULT 'org_principale';

ALTER TABLE "Client"                ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Contact"               ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Lead"                  ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "LeadMessage"           ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Activity"              ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Appointment"           ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "AvailabilityRule"      ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Soumission"            ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Quote"                 ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "QuoteLineItem"         ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Estimate"              ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "EstimateOption"        ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "EstimateLine"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "FichePiece"            ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "MurPiece"              ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ElementPiece"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "VariantePiece"         ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "VarianteMurRetire"     ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "VarianteElementRetire" ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Campagne"              ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "CampagneDestinataire"  ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "CampagneEvenement"     ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Infolettre"            ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "LeadEntreprise"        ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ScrapeRun"             ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "PermisSignal"          ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "Referrer"              ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ReferrerMessage"       ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "EntentePartenaire"     ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "AdInsight"             ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "ContentPost"           ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "SiteVue"               ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "VisualiseurRendu"      ALTER COLUMN "organizationId" DROP DEFAULT;
ALTER TABLE "VisualiseurDepense"    ALTER COLUMN "organizationId" DROP DEFAULT;

-- (c) clés étrangères (ON DELETE CASCADE) et index
ALTER TABLE "Campagne" ADD CONSTRAINT "Campagne_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CampagneDestinataire" ADD CONSTRAINT "CampagneDestinataire_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadEntreprise" ADD CONSTRAINT "LeadEntreprise_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScrapeRun" ADD CONSTRAINT "ScrapeRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Referrer" ADD CONSTRAINT "Referrer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Client" ADD CONSTRAINT "Client_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "QuoteLineItem" ADD CONSTRAINT "QuoteLineItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadMessage" ADD CONSTRAINT "LeadMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Soumission" ADD CONSTRAINT "Soumission_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AvailabilityRule" ADD CONSTRAINT "AvailabilityRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdInsight" ADD CONSTRAINT "AdInsight_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentPost" ADD CONSTRAINT "ContentPost_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FichePiece" ADD CONSTRAINT "FichePiece_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MurPiece" ADD CONSTRAINT "MurPiece_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ElementPiece" ADD CONSTRAINT "ElementPiece_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VariantePiece" ADD CONSTRAINT "VariantePiece_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianteMurRetire" ADD CONSTRAINT "VarianteMurRetire_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianteElementRetire" ADD CONSTRAINT "VarianteElementRetire_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SiteVue" ADD CONSTRAINT "SiteVue_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PermisSignal" ADD CONSTRAINT "PermisSignal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReferrerMessage" ADD CONSTRAINT "ReferrerMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EntentePartenaire" ADD CONSTRAINT "EntentePartenaire_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Estimate" ADD CONSTRAINT "Estimate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EstimateOption" ADD CONSTRAINT "EstimateOption_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EstimateLine" ADD CONSTRAINT "EstimateLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Infolettre" ADD CONSTRAINT "Infolettre_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CampagneEvenement" ADD CONSTRAINT "CampagneEvenement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VisualiseurRendu" ADD CONSTRAINT "VisualiseurRendu_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VisualiseurDepense" ADD CONSTRAINT "VisualiseurDepense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "Activity_organizationId_idx" ON "Activity"("organizationId");
CREATE INDEX "Appointment_organizationId_idx" ON "Appointment"("organizationId");
CREATE INDEX "AvailabilityRule_organizationId_idx" ON "AvailabilityRule"("organizationId");
CREATE INDEX "Campagne_organizationId_idx" ON "Campagne"("organizationId");
CREATE INDEX "CampagneDestinataire_organizationId_idx" ON "CampagneDestinataire"("organizationId");
CREATE INDEX "CampagneEvenement_organizationId_idx" ON "CampagneEvenement"("organizationId");
CREATE INDEX "Client_organizationId_idx" ON "Client"("organizationId");
CREATE INDEX "Contact_organizationId_idx" ON "Contact"("organizationId");
CREATE INDEX "ContentPost_organizationId_idx" ON "ContentPost"("organizationId");
CREATE INDEX "ElementPiece_organizationId_idx" ON "ElementPiece"("organizationId");
CREATE INDEX "EntentePartenaire_organizationId_idx" ON "EntentePartenaire"("organizationId");
CREATE INDEX "Estimate_organizationId_idx" ON "Estimate"("organizationId");
CREATE INDEX "EstimateLine_organizationId_idx" ON "EstimateLine"("organizationId");
CREATE INDEX "EstimateOption_organizationId_idx" ON "EstimateOption"("organizationId");
CREATE INDEX "FichePiece_organizationId_idx" ON "FichePiece"("organizationId");
CREATE INDEX "Lead_organizationId_idx" ON "Lead"("organizationId");
CREATE INDEX "LeadMessage_organizationId_idx" ON "LeadMessage"("organizationId");
CREATE INDEX "MurPiece_organizationId_idx" ON "MurPiece"("organizationId");
CREATE INDEX "QuoteLineItem_organizationId_idx" ON "QuoteLineItem"("organizationId");
CREATE INDEX "Referrer_organizationId_idx" ON "Referrer"("organizationId");
CREATE INDEX "ReferrerMessage_organizationId_idx" ON "ReferrerMessage"("organizationId");
CREATE INDEX "ScrapeRun_organizationId_idx" ON "ScrapeRun"("organizationId");
CREATE INDEX "SiteVue_organizationId_idx" ON "SiteVue"("organizationId");
CREATE INDEX "Soumission_organizationId_idx" ON "Soumission"("organizationId");
CREATE INDEX "VarianteElementRetire_organizationId_idx" ON "VarianteElementRetire"("organizationId");
CREATE INDEX "VarianteMurRetire_organizationId_idx" ON "VarianteMurRetire"("organizationId");
CREATE INDEX "VariantePiece_organizationId_idx" ON "VariantePiece"("organizationId");

-- (d) uniques globales → composites (organisation, clé)
DROP INDEX "AdInsight_platform_date_campaignId_key";
DROP INDEX "Infolettre_numero_key";
DROP INDEX "LeadEntreprise_neq_key";
DROP INDEX "LeadEntreprise_phone_key";
DROP INDEX "LeadEntreprise_rbqLicense_key";
DROP INDEX "PermisSignal_numero_key";
DROP INDEX "Quote_numero_key";
DROP INDEX "VisualiseurRendu_phoneE164_key";
CREATE UNIQUE INDEX "AdInsight_organizationId_platform_date_campaignId_key" ON "AdInsight"("organizationId", "platform", "date", "campaignId");
CREATE UNIQUE INDEX "Infolettre_organizationId_numero_key" ON "Infolettre"("organizationId", "numero");
CREATE UNIQUE INDEX "LeadEntreprise_organizationId_neq_key" ON "LeadEntreprise"("organizationId", "neq");
CREATE UNIQUE INDEX "LeadEntreprise_organizationId_rbqLicense_key" ON "LeadEntreprise"("organizationId", "rbqLicense");
CREATE UNIQUE INDEX "LeadEntreprise_organizationId_phone_key" ON "LeadEntreprise"("organizationId", "phone");
CREATE UNIQUE INDEX "PermisSignal_organizationId_numero_key" ON "PermisSignal"("organizationId", "numero");
CREATE UNIQUE INDEX "Quote_organizationId_numero_key" ON "Quote"("organizationId", "numero");
CREATE UNIQUE INDEX "VisualiseurRendu_organizationId_phoneE164_key" ON "VisualiseurRendu"("organizationId", "phoneE164");
ALTER TABLE "VisualiseurDepense" DROP CONSTRAINT "VisualiseurDepense_pkey",
ADD CONSTRAINT "VisualiseurDepense_pkey" PRIMARY KEY ("organizationId", "day");
