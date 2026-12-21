-- AlterEnum
ALTER TYPE "DocCategorie" ADD VALUE 'CONTRAT';

-- AlterTable

-- CreateTable
CREATE TABLE "ContratModele" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "publieLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContratModele_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContratClause" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "modeleId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "titre" TEXT,
    "corpsMarkdown" TEXT NOT NULL,
    "obligatoire" BOOLEAN NOT NULL DEFAULT false,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "forme" TEXT NOT NULL DEFAULT 'TEXTE',

    CONSTRAINT "ContratClause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContratSoumission" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "modeleId" TEXT NOT NULL,
    "choix" JSONB NOT NULL DEFAULT '{}',
    "corrections" JSONB NOT NULL DEFAULT '{}',
    "suggestionsIa" JSONB,
    "empreinteValidee" TEXT,
    "valideLe" TIMESTAMP(3),
    "valideParNom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContratSoumission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GarantieContrat" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "typeTravaux" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "dureeMois" INTEGER NOT NULL,
    "couverture" TEXT NOT NULL,
    "exclusions" TEXT NOT NULL DEFAULT '',
    "visitesMax" INTEGER NOT NULL DEFAULT 2,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "confirmee" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GarantieContrat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GarantiePreference" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "typeTravaux" TEXT NOT NULL,
    "dureeMois" INTEGER NOT NULL,
    "couverture" TEXT,
    "visitesMax" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GarantiePreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContratSigne" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "modeleId" TEXT NOT NULL,
    "modeleVersion" INTEGER NOT NULL,
    "clausesRetenues" TEXT[],
    "donneesSnapshot" JSONB NOT NULL,
    "garantiesSnapshot" JSONB NOT NULL,
    "htmlRendu" TEXT NOT NULL,
    "pdfSha256" TEXT NOT NULL,
    "signedName" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL,
    "signedIp" TEXT,
    "documentId" TEXT,
    "garantieDebutLe" DATE,
    "certificatDocumentId" TEXT,
    "certificatEnvoyeLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContratSigne_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContratModele_organizationId_version_key" ON "ContratModele"("organizationId", "version");

-- CreateIndex
CREATE INDEX "ContratClause_organizationId_idx" ON "ContratClause"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ContratClause_modeleId_code_key" ON "ContratClause"("modeleId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ContratSoumission_quoteId_key" ON "ContratSoumission"("quoteId");

-- CreateIndex
CREATE INDEX "ContratSoumission_organizationId_idx" ON "ContratSoumission"("organizationId");

-- CreateIndex
CREATE INDEX "GarantieContrat_quoteId_idx" ON "GarantieContrat"("quoteId");

-- CreateIndex
CREATE INDEX "GarantieContrat_organizationId_idx" ON "GarantieContrat"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "GarantiePreference_organizationId_typeTravaux_key" ON "GarantiePreference"("organizationId", "typeTravaux");

-- CreateIndex
CREATE UNIQUE INDEX "ContratSigne_quoteId_key" ON "ContratSigne"("quoteId");

-- CreateIndex
CREATE INDEX "ContratSigne_organizationId_idx" ON "ContratSigne"("organizationId");

-- AddForeignKey
ALTER TABLE "ContratModele" ADD CONSTRAINT "ContratModele_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratClause" ADD CONSTRAINT "ContratClause_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratClause" ADD CONSTRAINT "ContratClause_modeleId_fkey" FOREIGN KEY ("modeleId") REFERENCES "ContratModele"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratSoumission" ADD CONSTRAINT "ContratSoumission_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratSoumission" ADD CONSTRAINT "ContratSoumission_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratSoumission" ADD CONSTRAINT "ContratSoumission_modeleId_fkey" FOREIGN KEY ("modeleId") REFERENCES "ContratModele"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GarantieContrat" ADD CONSTRAINT "GarantieContrat_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GarantieContrat" ADD CONSTRAINT "GarantieContrat_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GarantiePreference" ADD CONSTRAINT "GarantiePreference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratSigne" ADD CONSTRAINT "ContratSigne_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratSigne" ADD CONSTRAINT "ContratSigne_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- Nouvelles tables à organizationId : politique org_isolation posée (T7.8).
SELECT public.rls_appliquer_organisation();
