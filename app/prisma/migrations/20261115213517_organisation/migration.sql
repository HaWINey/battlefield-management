-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "estOperateur" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationSettings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "raisonSociale" TEXT NOT NULL,
    "nomCommercial" TEXT NOT NULL,
    "neq" TEXT,
    "numeroTps" TEXT,
    "numeroTvq" TEXT,
    "licenceRbq" TEXT,
    "adresse" TEXT,
    "ville" TEXT,
    "province" TEXT NOT NULL DEFAULT 'QC',
    "codePostal" TEXT,
    "telephone" TEXT,
    "telephoneSoumissions" TEXT,
    "courriel" TEXT,
    "siteWeb" TEXT,
    "logoDocumentId" TEXT,
    "couleurPrimaire" TEXT,
    "signatureCommunications" TEXT,
    "representant" TEXT,
    "debutExercice" TEXT NOT NULL DEFAULT '01-01',
    "conditionsPaiementJours" INTEGER NOT NULL DEFAULT 30,
    "piedFacture" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationSettings_organizationId_key" ON "OrganizationSettings"("organizationId");

-- AddForeignKey
ALTER TABLE "OrganizationSettings" ADD CONSTRAINT "OrganizationSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Données : l'organisation opératrice (Exemple) et son identité, reprises des valeurs codées en dur (reconnaissance étape 0).
-- Retour : DROP TABLE "OrganizationSettings"; DROP TABLE "Organization";
INSERT INTO "Organization" ("id", "nom", "estOperateur", "updatedAt")
VALUES ('org_principale', 'Exemple Construction', true, CURRENT_TIMESTAMP);
INSERT INTO "OrganizationSettings" ("id", "organizationId", "raisonSociale", "nomCommercial", "neq", "licenceRbq",
  "adresse", "ville", "province", "codePostal", "telephone", "telephoneSoumissions", "courriel", "siteWeb",
  "couleurPrimaire", "signatureCommunications", "representant", "updatedAt")
VALUES ('orgset_principale', 'org_principale', '1234-5678 Québec inc.', 'Exemple Construction', '1234567890', '1234-5678-9-01',
  '100, rue Principale', 'Québec', 'QC', 'G1A 1A1', '418-555-0100', '418 555-0142',
  'info@exemple-construction.ca', 'exemple-construction.ca', '#d04c6c', 'Exemple', 'Alex Admin', CURRENT_TIMESTAMP);
