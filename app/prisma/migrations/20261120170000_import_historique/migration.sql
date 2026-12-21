-- Import de l'historique (fonction payante import_historique, lot H0). ADDITIVE : 9 tables nouvelles, toutes scopées par
-- organisation (ORG_SCOPED_MODELS + RLS org_isolation), et données d'accès (plans, surcharge de Exemple).
-- Retour : migrations-manuelles/2026-11-20-import-historique-retour.sql

-- CreateEnum
CREATE TYPE "StatutImportHistorique" AS ENUM ('OUVERT', 'EN_ATTENTE', 'EN_ANALYSE', 'EN_PAUSE', 'A_REVISER', 'TERMINE');

-- CreateEnum
CREATE TYPE "StatutDocumentHistorique" AS ENUM ('RECU', 'LU', 'EN_ANALYSE', 'A_REVISER', 'VALIDE', 'REJETE', 'ECHEC', 'IGNORE', 'DOUBLON', 'REFUSE');

-- CreateEnum
CREATE TYPE "TypeDocumentHistorique" AS ENUM ('INCONNU', 'SOUMISSION', 'FACTURE_FOURNISSEUR', 'RAPPORT', 'LISTE_PRIX', 'HORS_SUJET');

-- CreateEnum
CREATE TYPE "LectureDocumentHistorique" AS ENUM ('PDF_TEXTE', 'PDF_NUMERISE', 'PDF_MIXTE', 'IMAGE', 'WORD', 'TABLEUR');

-- CreateEnum
CREATE TYPE "StatutRevisionHistorique" AS ENUM ('A_REVISER', 'VALIDE', 'REJETE');

-- CreateEnum
CREATE TYPE "SourceExtractionHistorique" AS ENUM ('CODE', 'IA', 'MANUEL');

-- CreateEnum
CREATE TYPE "IssueSoumissionHistorique" AS ENUM ('INCONNUE', 'GAGNEE', 'PERDUE');

-- CreateEnum
CREATE TYPE "NatureLigneHistorique" AS ENUM ('INCONNUE', 'MATERIAU', 'MAIN_OEUVRE', 'EQUIPEMENT', 'SOUS_TRAITANCE', 'FORFAIT', 'FRAIS', 'ESCOMPTE', 'TAXE');

-- CreateEnum
CREATE TYPE "ModePropositionEstimateur" AS ENUM ('CONSTRUIRE', 'ADAPTER');

-- CreateEnum
CREATE TYPE "StatutPropositionEstimateur" AS ENUM ('BROUILLON', 'A_REVISER', 'ACCEPTEE_PARTIELLEMENT', 'ACCEPTEE', 'REMPLACEE');

-- CreateEnum
CREATE TYPE "StatutPropositionHistorique" AS ENUM ('PROPOSEE', 'ACCEPTEE', 'REFUSEE', 'A_REVOIR');

-- CreateTable
CREATE TABLE "ImportHistorique" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "statut" "StatutImportHistorique" NOT NULL DEFAULT 'OUVERT',
    "nbFichiers" INTEGER NOT NULL DEFAULT 0,
    "nbDoublons" INTEGER NOT NULL DEFAULT 0,
    "nbRefuses" INTEGER NOT NULL DEFAULT 0,
    "octets" BIGINT NOT NULL DEFAULT 0,
    "pagesTotal" INTEGER NOT NULL DEFAULT 0,
    "pagesIa" INTEGER NOT NULL DEFAULT 0,
    "coutEstimeUsd" DECIMAL(12,4),
    "coutReelUsd" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "devis" JSONB,
    "lanceLe" TIMESTAMP(3),
    "lanceParId" TEXT,
    "creeParId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentHistorique" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "cleStockage" TEXT,
    "nom" TEXT NOT NULL,
    "chemin" TEXT,
    "mime" TEXT,
    "taille" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "statut" "StatutDocumentHistorique" NOT NULL DEFAULT 'RECU',
    "raison" TEXT,
    "typeDetecte" "TypeDocumentHistorique" NOT NULL DEFAULT 'INCONNU',
    "lecture" "LectureDocumentHistorique",
    "pages" INTEGER,
    "pagesSansTexte" INTEGER,
    "texte" TEXT,
    "doublonDeId" TEXT,
    "versionDeId" TEXT,
    "modele" TEXT,
    "coutUsd" DECIMAL(12,4),
    "confiance" DOUBLE PRECISION,
    "revuParId" TEXT,
    "revuLe" TIMESTAMP(3),
    "creeParId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PieceHistorique" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "typeDocument" "TypeDocumentHistorique" NOT NULL DEFAULT 'INCONNU',
    "source" "SourceExtractionHistorique" NOT NULL DEFAULT 'CODE',
    "statut" "StatutRevisionHistorique" NOT NULL DEFAULT 'A_REVISER',
    "date" TIMESTAMP(3),
    "numero" TEXT,
    "ville" TEXT,
    "region" TEXT,
    "typeSoumission" TEXT,
    "categorie" TEXT,
    "sousTotal" DECIMAL(12,2),
    "tps" DECIMAL(12,2),
    "tvq" DECIMAL(12,2),
    "total" DECIMAL(12,2),
    "acompte" DECIMAL(12,2),
    "issue" "IssueSoumissionHistorique" NOT NULL DEFAULT 'INCONNUE',
    "fournisseur" TEXT,
    "alertes" JSONB,
    "groupe" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PieceHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LigneHistorique" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "pieceId" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL,
    "quantite" DECIMAL(14,4),
    "uniteBrute" TEXT,
    "unite" TEXT,
    "prixUnitaire" DECIMAL(14,4),
    "montant" DECIMAL(12,2),
    "nature" "NatureLigneHistorique" NOT NULL DEFAULT 'INCONNUE',
    "groupe" TEXT,
    "heures" DECIMAL(10,2),
    "taux" DECIMAL(10,2),
    "confiance" DOUBLE PRECISION,
    "posteId" TEXT,
    "origine" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LigneHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosteHistorique" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "unite" TEXT,
    "nature" "NatureLigneHistorique" NOT NULL DEFAULT 'INCONNUE',
    "categorie" TEXT,
    "assemblyCode" TEXT,
    "materialCode" TEXT,
    "workTaskCode" TEXT,
    "nbSources" INTEGER NOT NULL DEFAULT 0,
    "statistiques" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PosteHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObservationHistorique" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "documentId" TEXT,
    "tache" TEXT NOT NULL,
    "workTaskCode" TEXT,
    "quantite" DECIMAL(14,4),
    "unite" TEXT,
    "heuresPersonne" DECIMAL(10,2),
    "date" TIMESTAMP(3),
    "conditions" JSONB,
    "statut" "StatutRevisionHistorique" NOT NULL DEFAULT 'A_REVISER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ObservationHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropositionEstimateur" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "mode" "ModePropositionEstimateur" NOT NULL,
    "statut" "StatutPropositionEstimateur" NOT NULL DEFAULT 'BROUILLON',
    "nbDocuments" INTEGER NOT NULL DEFAULT 0,
    "documentsJusquau" TIMESTAMP(3),
    "resume" JSONB,
    "validation" JSONB,
    "coutIaUsd" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropositionEstimateur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropositionHistorique" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propositionEstimateurId" TEXT,
    "cibleType" TEXT NOT NULL,
    "cibleId" TEXT,
    "champ" TEXT,
    "valeurActuelle" JSONB,
    "valeurProposee" JSONB NOT NULL,
    "origine" TEXT NOT NULL,
    "confiance" DOUBLE PRECISION,
    "nbSources" INTEGER NOT NULL DEFAULT 0,
    "periodeDebut" TIMESTAMP(3),
    "periodeFin" TIMESTAMP(3),
    "explication" TEXT,
    "statut" "StatutPropositionHistorique" NOT NULL DEFAULT 'PROPOSEE',
    "decideParId" TEXT,
    "decideLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropositionHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProvenanceHistorique" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "cibleType" TEXT NOT NULL,
    "cibleId" TEXT NOT NULL,
    "champ" TEXT,
    "propositionId" TEXT,
    "sources" JSONB NOT NULL,
    "sourceSupprimee" BOOLEAN NOT NULL DEFAULT false,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProvenanceHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportHistorique_organizationId_createdAt_idx" ON "ImportHistorique"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "ImportHistorique_organizationId_statut_idx" ON "ImportHistorique"("organizationId", "statut");

-- CreateIndex
CREATE INDEX "DocumentHistorique_organizationId_importId_statut_idx" ON "DocumentHistorique"("organizationId", "importId", "statut");

-- CreateIndex
CREATE INDEX "DocumentHistorique_organizationId_sha256_idx" ON "DocumentHistorique"("organizationId", "sha256");

-- CreateIndex
CREATE INDEX "PieceHistorique_organizationId_documentId_idx" ON "PieceHistorique"("organizationId", "documentId");

-- CreateIndex
CREATE INDEX "PieceHistorique_organizationId_typeDocument_statut_idx" ON "PieceHistorique"("organizationId", "typeDocument", "statut");

-- CreateIndex
CREATE INDEX "LigneHistorique_organizationId_pieceId_idx" ON "LigneHistorique"("organizationId", "pieceId");

-- CreateIndex
CREATE INDEX "LigneHistorique_organizationId_posteId_idx" ON "LigneHistorique"("organizationId", "posteId");

-- CreateIndex
CREATE UNIQUE INDEX "PosteHistorique_organizationId_cle_key" ON "PosteHistorique"("organizationId", "cle");

-- CreateIndex
CREATE INDEX "ObservationHistorique_organizationId_workTaskCode_idx" ON "ObservationHistorique"("organizationId", "workTaskCode");

-- CreateIndex
CREATE UNIQUE INDEX "PropositionEstimateur_organizationId_version_key" ON "PropositionEstimateur"("organizationId", "version");

-- CreateIndex
CREATE INDEX "PropositionHistorique_organizationId_statut_idx" ON "PropositionHistorique"("organizationId", "statut");

-- CreateIndex
CREATE INDEX "PropositionHistorique_organizationId_cibleType_cibleId_idx" ON "PropositionHistorique"("organizationId", "cibleType", "cibleId");

-- CreateIndex
CREATE INDEX "ProvenanceHistorique_organizationId_cibleType_cibleId_idx" ON "ProvenanceHistorique"("organizationId", "cibleType", "cibleId");

-- AddForeignKey
ALTER TABLE "ImportHistorique" ADD CONSTRAINT "ImportHistorique_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentHistorique" ADD CONSTRAINT "DocumentHistorique_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentHistorique" ADD CONSTRAINT "DocumentHistorique_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ImportHistorique"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PieceHistorique" ADD CONSTRAINT "PieceHistorique_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PieceHistorique" ADD CONSTRAINT "PieceHistorique_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "DocumentHistorique"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneHistorique" ADD CONSTRAINT "LigneHistorique_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneHistorique" ADD CONSTRAINT "LigneHistorique_pieceId_fkey" FOREIGN KEY ("pieceId") REFERENCES "PieceHistorique"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneHistorique" ADD CONSTRAINT "LigneHistorique_posteId_fkey" FOREIGN KEY ("posteId") REFERENCES "PosteHistorique"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosteHistorique" ADD CONSTRAINT "PosteHistorique_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObservationHistorique" ADD CONSTRAINT "ObservationHistorique_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObservationHistorique" ADD CONSTRAINT "ObservationHistorique_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "DocumentHistorique"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropositionEstimateur" ADD CONSTRAINT "PropositionEstimateur_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropositionHistorique" ADD CONSTRAINT "PropositionHistorique_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropositionHistorique" ADD CONSTRAINT "PropositionHistorique_propositionEstimateurId_fkey" FOREIGN KEY ("propositionEstimateurId") REFERENCES "PropositionEstimateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvenanceHistorique" ADD CONSTRAINT "ProvenanceHistorique_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- RLS des nouvelles tables d'organisation (T7.8).
SELECT public.rls_appliquer_organisation();

-- Accès (lib/acces/fonctions.ts) : import_historique est EXCLUE de BETA (vendue à part, activée par surcharge dans la
-- console), avec ses deux enveloppes de base (1 000 pages analysées, 30 $ US d'IA, cumulatives).
UPDATE "Plan"
SET features = features || '{"import_historique": false}'::jsonb,
    limites = limites || '{"historiquePages": 1000, "historiqueBudgetUsd": 30}'::jsonb,
    "updatedAt" = now()
WHERE code = 'BETA';
UPDATE "Plan"
SET features = features || '{"import_historique": true}'::jsonb,
    "updatedAt" = now()
WHERE code = 'OPERATEUR';

-- Exemple (plan OPERATEUR, tout inclus) : rien ne change tant que la fonction n'est pas activée pour elle (pilote) ;
-- surcharge « false » à retirer ou passer à « true » dans la console (Accès aux modules).
INSERT INTO "OrganizationEntitlement" (id, "organizationId", cle, valeur, motif, "modifieParId", "modifieLe")
SELECT 'ent_import_historique_operatrice', id, 'import_historique', 'false'::jsonb, 'Import de l''historique : désactivé jusqu''au pilote', 'migration', now()
FROM "Organization" WHERE "estOperateur" = true
ON CONFLICT ("organizationId", cle) DO NOTHING;
