-- CreateEnum
CREATE TYPE "ConfigStatut" AS ENUM ('BROUILLON', 'COQUILLE_VALIDEE', 'PRET', 'ENVOYE', 'CHOIX_RECUS', 'ARCHIVE');

-- CreateEnum
CREATE TYPE "NoteConfigStatut" AS ENUM ('OUVERTE', 'APPLIQUEE', 'REJETEE');

-- CreateTable
CREATE TABLE "Configurateur" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT,
    "clientId" TEXT,
    "projectId" TEXT,
    "ficheId" TEXT,
    "estimateId" TEXT,
    "plancheId" TEXT,
    "titre" TEXT NOT NULL,
    "statut" "ConfigStatut" NOT NULL DEFAULT 'BROUILLON',
    "scene" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "gabaritId" TEXT,
    "creeParId" TEXT,
    "captures" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Configurateur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigurateurVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "configurateurId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "scene" JSONB NOT NULL,
    "resume" TEXT NOT NULL,
    "auteur" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfigurateurVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigurateurNote" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "configurateurId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "z" DOUBLE PRECISION NOT NULL,
    "zoneId" TEXT,
    "elementId" TEXT,
    "texte" TEXT NOT NULL,
    "captureDocumentId" TEXT,
    "statut" "NoteConfigStatut" NOT NULL DEFAULT 'OUVERTE',
    "reponse" TEXT,
    "auteurNom" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolueLe" TIMESTAMP(3),

    CONSTRAINT "ConfigurateurNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigurateurPartage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "configurateurId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "versionFigee" INTEGER NOT NULL,
    "expireLe" TIMESTAMP(3),
    "revoqueLe" TIMESTAMP(3),
    "vues" INTEGER NOT NULL DEFAULT 0,
    "derniereVueLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfigurateurPartage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigurateurChoix" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "configurateurId" TEXT NOT NULL,
    "partageId" TEXT NOT NULL,
    "variantes" JSONB NOT NULL,
    "finis" JSONB NOT NULL,
    "message" TEXT,
    "imageDocumentId" TEXT,
    "appareil" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "traiteLe" TIMESTAMP(3),

    CONSTRAINT "ConfigurateurChoix_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigurateurGabarit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "piece" TEXT,
    "scene" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConfigurateurGabarit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FiniCatalogue" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "famille" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "couleurHex" TEXT NOT NULL,
    "texture" TEXT NOT NULL DEFAULT 'aucune',
    "rugosite" DOUBLE PRECISION,
    "metal" DOUBLE PRECISION,
    "imageEchantillonDocumentId" TEXT,
    "materialId" TEXT,
    "productListingId" TEXT,
    "gamme" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "visibleClient" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiniCatalogue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Configurateur_organizationId_idx" ON "Configurateur"("organizationId");

-- CreateIndex
CREATE INDEX "Configurateur_leadId_idx" ON "Configurateur"("leadId");

-- CreateIndex
CREATE INDEX "Configurateur_clientId_idx" ON "Configurateur"("clientId");

-- CreateIndex
CREATE INDEX "Configurateur_projectId_idx" ON "Configurateur"("projectId");

-- CreateIndex
CREATE INDEX "Configurateur_ficheId_idx" ON "Configurateur"("ficheId");

-- CreateIndex
CREATE INDEX "ConfigurateurVersion_organizationId_idx" ON "ConfigurateurVersion"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ConfigurateurVersion_configurateurId_version_key" ON "ConfigurateurVersion"("configurateurId", "version");

-- CreateIndex
CREATE INDEX "ConfigurateurNote_configurateurId_statut_idx" ON "ConfigurateurNote"("configurateurId", "statut");

-- CreateIndex
CREATE INDEX "ConfigurateurNote_organizationId_idx" ON "ConfigurateurNote"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ConfigurateurPartage_token_key" ON "ConfigurateurPartage"("token");

-- CreateIndex
CREATE INDEX "ConfigurateurPartage_configurateurId_idx" ON "ConfigurateurPartage"("configurateurId");

-- CreateIndex
CREATE INDEX "ConfigurateurPartage_organizationId_idx" ON "ConfigurateurPartage"("organizationId");

-- CreateIndex
CREATE INDEX "ConfigurateurChoix_configurateurId_idx" ON "ConfigurateurChoix"("configurateurId");

-- CreateIndex
CREATE INDEX "ConfigurateurChoix_partageId_createdAt_idx" ON "ConfigurateurChoix"("partageId", "createdAt");

-- CreateIndex
CREATE INDEX "ConfigurateurChoix_organizationId_idx" ON "ConfigurateurChoix"("organizationId");

-- CreateIndex
CREATE INDEX "ConfigurateurGabarit_organizationId_idx" ON "ConfigurateurGabarit"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ConfigurateurGabarit_organizationId_nom_key" ON "ConfigurateurGabarit"("organizationId", "nom");

-- CreateIndex
CREATE INDEX "FiniCatalogue_organizationId_idx" ON "FiniCatalogue"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "FiniCatalogue_organizationId_famille_cle_key" ON "FiniCatalogue"("organizationId", "famille", "cle");

-- AddForeignKey
ALTER TABLE "Configurateur" ADD CONSTRAINT "Configurateur_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Configurateur" ADD CONSTRAINT "Configurateur_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Configurateur" ADD CONSTRAINT "Configurateur_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Configurateur" ADD CONSTRAINT "Configurateur_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Configurateur" ADD CONSTRAINT "Configurateur_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurVersion" ADD CONSTRAINT "ConfigurateurVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurVersion" ADD CONSTRAINT "ConfigurateurVersion_configurateurId_fkey" FOREIGN KEY ("configurateurId") REFERENCES "Configurateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurNote" ADD CONSTRAINT "ConfigurateurNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurNote" ADD CONSTRAINT "ConfigurateurNote_configurateurId_fkey" FOREIGN KEY ("configurateurId") REFERENCES "Configurateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurPartage" ADD CONSTRAINT "ConfigurateurPartage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurPartage" ADD CONSTRAINT "ConfigurateurPartage_configurateurId_fkey" FOREIGN KEY ("configurateurId") REFERENCES "Configurateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurChoix" ADD CONSTRAINT "ConfigurateurChoix_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurChoix" ADD CONSTRAINT "ConfigurateurChoix_configurateurId_fkey" FOREIGN KEY ("configurateurId") REFERENCES "Configurateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurChoix" ADD CONSTRAINT "ConfigurateurChoix_partageId_fkey" FOREIGN KEY ("partageId") REFERENCES "ConfigurateurPartage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigurateurGabarit" ADD CONSTRAINT "ConfigurateurGabarit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FiniCatalogue" ADD CONSTRAINT "FiniCatalogue_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : politiques d'organisation sur les nouvelles tables
SELECT public.rls_appliquer_organisation();
