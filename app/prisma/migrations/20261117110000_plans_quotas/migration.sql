-- Module 13 T13.3–T13.4 : plans d'accès, surcharges par entreprise, stockage utilisé, compteurs d'utilisation.
-- Migration ADDITIVE : aucune colonne ni donnée existante modifiée ou supprimée (FeatureFlag gardée, plus lue).
-- Plans de départ : BETA (R8 : tout sauf ia_receptionniste, scraping_entreprises_rbq, scraping_permis, mcp, api_publique ;
-- limites §5) et OPERATEUR (illimité : toutes les fonctions présentes et futures, aucune limite) attribué à l'organisation
-- opératrice (Exemple) → RIEN ne change pour Exemple. Les autres organisations existantes reçoivent BETA.
-- Ids déterministes ('plan_beta', 'plan_operateur') : rejouable. Retour : migrations-manuelles/2026-11-17-plans-retour.sql.

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "planId" TEXT;

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "features" JSONB NOT NULL DEFAULT '{}',
    "limites" JSONB NOT NULL DEFAULT '{}',
    "illimite" BOOLEAN NOT NULL DEFAULT false,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationEntitlement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "valeur" JSONB NOT NULL,
    "motif" TEXT,
    "modifieParId" TEXT NOT NULL,
    "modifieLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorageUsage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "octetsUtilises" BIGINT NOT NULL DEFAULT 0,
    "majLe" TIMESTAMP(3) NOT NULL,
    "recalculeLe" TIMESTAMP(3),
    "seuilAlerte" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StorageUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompteurUsage" (
    "organizationId" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "periode" TEXT NOT NULL,
    "valeur" INTEGER NOT NULL DEFAULT 0,
    "majLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompteurUsage_pkey" PRIMARY KEY ("organizationId","cle","periode")
);

-- CreateIndex
CREATE UNIQUE INDEX "Plan_code_key" ON "Plan"("code");

-- CreateIndex
CREATE INDEX "OrganizationEntitlement_organizationId_idx" ON "OrganizationEntitlement"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationEntitlement_organizationId_cle_key" ON "OrganizationEntitlement"("organizationId", "cle");

-- CreateIndex
CREATE UNIQUE INDEX "StorageUsage_organizationId_key" ON "StorageUsage"("organizationId");

-- AddForeignKey
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationEntitlement" ADD CONSTRAINT "OrganizationEntitlement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorageUsage" ADD CONSTRAINT "StorageUsage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompteurUsage" ADD CONSTRAINT "CompteurUsage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Données : plans de départ (valeurs = PLAN_BETA / PLAN_OPERATEUR de src/lib/acces/fonctions.ts ; test fonctions.int.test.ts)
INSERT INTO "Plan" ("id", "code", "nom", "description", "features", "limites", "illimite", "actif", "createdAt", "updatedAt") VALUES
  ('plan_beta', 'BETA', 'Bêta', 'Plan de la bêta publique (module 13 R8).', '{"crm": true, "soumissions": true, "projets": true, "pointage": true, "documents": true, "chat_interne": true, "estimateur_v2": true, "demandes_prix_fournisseurs": true, "demandes_prix_sous_traitants": true, "comptabilite": true, "banque": true, "taxes": true, "paie": true, "flotte": true, "approvisionnement": true, "fiches": true, "formulaires": true, "securite": true, "conformite_quebec": true, "portail_sous_traitants": true, "portail_client": true, "paiements_en_ligne": true, "textos": true, "avis_google": true, "campagnes_courriel": true, "infolettre": true, "publications_sociales": true, "referencement_partenaires": true, "site_web": true, "ia_brouillon_soumission": true, "ia_ocr_documents": true, "ia_analyse_campagnes": true, "ia_receptionniste": false, "ia_visualiseur": true, "ia_assistant": true, "scraping_produits_quincailleries": true, "scraping_entreprises_rbq": false, "scraping_permis": false, "enrichissement_web": true, "mcp": true, "api_publique": false, "multi_division": true}'::jsonb, '{"stockageGo": 15, "utilisateurs": 10, "iaBudgetMensuelUsd": 25, "iaAppelsParJour": 300, "scrapingRequetesParJour": 500, "courrielsParJour": 500, "textosParMois": 300, "tailleMaxFichierMo": 100}'::jsonb, false, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('plan_operateur', 'OPERATEUR', 'Opérateur', 'Organisation opératrice de la plateforme : tout, aucune limite.', '{"crm": true, "soumissions": true, "projets": true, "pointage": true, "documents": true, "chat_interne": true, "estimateur_v2": true, "demandes_prix_fournisseurs": true, "demandes_prix_sous_traitants": true, "comptabilite": true, "banque": true, "taxes": true, "paie": true, "flotte": true, "approvisionnement": true, "fiches": true, "formulaires": true, "securite": true, "conformite_quebec": true, "portail_sous_traitants": true, "portail_client": true, "paiements_en_ligne": true, "textos": true, "avis_google": true, "campagnes_courriel": true, "infolettre": true, "publications_sociales": true, "referencement_partenaires": true, "site_web": true, "ia_brouillon_soumission": true, "ia_ocr_documents": true, "ia_analyse_campagnes": true, "ia_receptionniste": true, "ia_visualiseur": true, "ia_assistant": true, "scraping_produits_quincailleries": true, "scraping_entreprises_rbq": true, "scraping_permis": true, "enrichissement_web": true, "mcp": true, "api_publique": true, "multi_division": true}'::jsonb, '{}'::jsonb, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

UPDATE "Organization" SET "planId" = 'plan_operateur' WHERE "estOperateur" = true AND "planId" IS NULL;
UPDATE "Organization" SET "planId" = 'plan_beta' WHERE "estOperateur" = false AND "planId" IS NULL;

-- RLS (T7.8) : les nouvelles tables d'organisation (OrganizationEntitlement, StorageUsage, CompteurUsage) reçoivent org_isolation.
SELECT public.rls_appliquer_organisation();
