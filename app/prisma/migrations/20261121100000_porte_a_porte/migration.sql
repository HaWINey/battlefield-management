-- AlterEnum
ALTER TYPE "LeadSource" ADD VALUE 'PORTE_A_PORTE';

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'VENDEUR_PAP';

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "photosReference" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "categorieTravauxId" TEXT,
ADD COLUMN     "vendeurPapId" TEXT;

-- CreateTable
CREATE TABLE "AdresseRef" (
    "id" TEXT NOT NULL,
    "matricule" TEXT,
    "numero" TEXT NOT NULL,
    "unite" TEXT,
    "rue" TEXT NOT NULL,
    "ville" TEXT NOT NULL,
    "codeMunicipalite" TEXT NOT NULL,
    "codePostal" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "categorie" TEXT,
    "utilisation" TEXT,
    "nbUnites" INTEGER,
    "anneeConstruction" INTEGER,
    "nbLogements" INTEGER,
    "etages" INTEGER,
    "aireEtagesM2" DOUBLE PRECISION,
    "aireTerrainM2" DOUBLE PRECISION,
    "valeur" INTEGER,
    "valeurTerrain" INTEGER,
    "valeurBatiment" INTEGER,
    "dateInscription" DATE,
    "idBatiment" TEXT NOT NULL,
    "majLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdresseRef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PermisVille" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "adresse" TEXT NOT NULL,
    "domaine" TEXT,
    "raison" TEXT,
    "typePermis" TEXT,
    "arrondissement" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "majLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PermisVille_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReglementMunicipal" (
    "codeMunicipalite" TEXT NOT NULL,
    "ville" TEXT NOT NULL,
    "etat" TEXT NOT NULL DEFAULT 'A_VERIFIER',
    "permisRequis" BOOLEAN NOT NULL DEFAULT true,
    "dureePermisJours" INTEGER,
    "jours" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[],
    "heureDebut" TEXT NOT NULL DEFAULT '09:00',
    "heureFin" TEXT NOT NULL DEFAULT '20:00',
    "lienRole" TEXT,
    "lienRoleDirect" BOOLEAN NOT NULL DEFAULT false,
    "lienReglement" TEXT,
    "notes" TEXT,
    "confirmeParId" TEXT,
    "confirmeLe" TIMESTAMP(3),
    "majLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReglementMunicipal_pkey" PRIMARY KEY ("codeMunicipalite")
);

-- CreateTable
CREATE TABLE "ImportReferentiel" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    "etat" TEXT NOT NULL DEFAULT 'EN_COURS',
    "lues" INTEGER NOT NULL DEFAULT 0,
    "ajoutees" INTEGER NOT NULL DEFAULT 0,
    "modifiees" INTEGER NOT NULL DEFAULT 0,
    "retirees" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,

    CONSTRAINT "ImportReferentiel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategorieTravaux" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "couleur" TEXT NOT NULL,
    "icone" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "motsCles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategorieTravaux_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatutPorte" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "couleur" TEXT NOT NULL,
    "icone" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "grosBouton" BOOLEAN NOT NULL DEFAULT false,
    "type" TEXT NOT NULL,
    "blocageJours" INTEGER,
    "automatique" BOOLEAN NOT NULL DEFAULT false,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatutPorte_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Porte" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "adresseRefId" TEXT,
    "adresseManuelle" TEXT,
    "ville" TEXT,
    "codeMunicipalite" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "positionCorrigee" BOOLEAN NOT NULL DEFAULT false,
    "idBatiment" TEXT,
    "unite" TEXT,
    "statutId" TEXT,
    "tentatives" INTEGER NOT NULL DEFAULT 0,
    "derniereVisite" TIMESTAMP(3),
    "prochaineVisite" TIMESTAMP(3),
    "bloqueeJusqua" TIMESTAMP(3),
    "bloqueeSansFin" BOOLEAN NOT NULL DEFAULT false,
    "dernierVendeurId" TEXT,
    "leadId" TEXT,
    "accrocheLaisse" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Porte_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cognage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "porteId" TEXT NOT NULL,
    "vendeurId" TEXT NOT NULL,
    "statutId" TEXT NOT NULL,
    "faitLe" TIMESTAMP(3) NOT NULL,
    "recuLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "precisionM" DOUBLE PRECISION,
    "distanceM" DOUBLE PRECISION,
    "aDistance" BOOLEAN NOT NULL DEFAULT false,
    "horsPlage" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "quartId" TEXT,
    "idClient" TEXT NOT NULL,

    CONSTRAINT "Cognage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Territoire" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "couleur" TEXT NOT NULL DEFAULT '#2563eb',
    "polygone" JSONB NOT NULL,
    "minLat" DOUBLE PRECISION NOT NULL,
    "minLng" DOUBLE PRECISION NOT NULL,
    "maxLat" DOUBLE PRECISION NOT NULL,
    "maxLng" DOUBLE PRECISION NOT NULL,
    "nbPortes" INTEGER NOT NULL DEFAULT 0,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "debut" TIMESTAMP(3),
    "fin" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Territoire_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TerritoireAssignation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "territoireId" TEXT NOT NULL,
    "vendeurId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TerritoireAssignation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendeurPap" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tauxCommission" DECIMAL(9,6),
    "slug" TEXT NOT NULL,
    "photoDocumentId" TEXT,
    "presentation" TEXT,
    "telephone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendeurPap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuartPap" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendeurId" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    "territoireId" TEXT,
    "timeClockEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuartPap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionVendeur" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendeurId" TEXT NOT NULL,
    "quartId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "precisionM" DOUBLE PRECISION,

    CONSTRAINT "PositionVendeur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PermisVendeur" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendeurId" TEXT NOT NULL,
    "codeMunicipalite" TEXT NOT NULL,
    "numero" TEXT,
    "debut" DATE,
    "fin" DATE NOT NULL,
    "documentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PermisVendeur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionPap" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendeurId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "base" DECIMAL(14,2) NOT NULL,
    "taux" DECIMAL(9,6) NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'CALCULEE',
    "calculeeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueLe" TIMESTAMP(3),
    "payeeLe" TIMESTAMP(3),
    "annuleeLe" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommissionPap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObjectifPap" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendeurId" TEXT,
    "mesure" TEXT NOT NULL,
    "periode" TEXT NOT NULL,
    "cible" INTEGER NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ObjectifPap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitionPap" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "mesure" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL,
    "fin" TIMESTAMP(3) NOT NULL,
    "prix" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompetitionPap_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdresseRef_lat_lng_idx" ON "AdresseRef"("lat", "lng");

-- CreateIndex
CREATE INDEX "AdresseRef_ville_rue_numero_idx" ON "AdresseRef"("ville", "rue", "numero");

-- CreateIndex
CREATE INDEX "AdresseRef_matricule_idx" ON "AdresseRef"("matricule");

-- CreateIndex
CREATE INDEX "AdresseRef_idBatiment_idx" ON "AdresseRef"("idBatiment");

-- CreateIndex
CREATE INDEX "PermisVille_lat_lng_idx" ON "PermisVille"("lat", "lng");

-- CreateIndex
CREATE INDEX "PermisVille_date_idx" ON "PermisVille"("date");

-- CreateIndex
CREATE INDEX "ImportReferentiel_source_debut_idx" ON "ImportReferentiel"("source", "debut");

-- CreateIndex
CREATE INDEX "CategorieTravaux_organizationId_idx" ON "CategorieTravaux"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "CategorieTravaux_organizationId_code_key" ON "CategorieTravaux"("organizationId", "code");

-- CreateIndex
CREATE INDEX "StatutPorte_organizationId_idx" ON "StatutPorte"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "StatutPorte_organizationId_code_key" ON "StatutPorte"("organizationId", "code");

-- CreateIndex
CREATE INDEX "Porte_organizationId_lat_lng_idx" ON "Porte"("organizationId", "lat", "lng");

-- CreateIndex
CREATE INDEX "Porte_organizationId_prochaineVisite_idx" ON "Porte"("organizationId", "prochaineVisite");

-- CreateIndex
CREATE INDEX "Porte_leadId_idx" ON "Porte"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "Porte_organizationId_adresseRefId_key" ON "Porte"("organizationId", "adresseRefId");

-- CreateIndex
CREATE UNIQUE INDEX "Cognage_idClient_key" ON "Cognage"("idClient");

-- CreateIndex
CREATE INDEX "Cognage_organizationId_faitLe_idx" ON "Cognage"("organizationId", "faitLe");

-- CreateIndex
CREATE INDEX "Cognage_porteId_faitLe_idx" ON "Cognage"("porteId", "faitLe");

-- CreateIndex
CREATE INDEX "Cognage_vendeurId_faitLe_idx" ON "Cognage"("vendeurId", "faitLe");

-- CreateIndex
CREATE INDEX "Territoire_organizationId_idx" ON "Territoire"("organizationId");

-- CreateIndex
CREATE INDEX "TerritoireAssignation_organizationId_idx" ON "TerritoireAssignation"("organizationId");

-- CreateIndex
CREATE INDEX "TerritoireAssignation_vendeurId_idx" ON "TerritoireAssignation"("vendeurId");

-- CreateIndex
CREATE UNIQUE INDEX "TerritoireAssignation_territoireId_vendeurId_key" ON "TerritoireAssignation"("territoireId", "vendeurId");

-- CreateIndex
CREATE UNIQUE INDEX "VendeurPap_userId_key" ON "VendeurPap"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "VendeurPap_slug_key" ON "VendeurPap"("slug");

-- CreateIndex
CREATE INDEX "VendeurPap_organizationId_idx" ON "VendeurPap"("organizationId");

-- CreateIndex
CREATE INDEX "QuartPap_organizationId_vendeurId_debut_idx" ON "QuartPap"("organizationId", "vendeurId", "debut");

-- CreateIndex
CREATE INDEX "PositionVendeur_organizationId_vendeurId_at_idx" ON "PositionVendeur"("organizationId", "vendeurId", "at");

-- CreateIndex
CREATE INDEX "PermisVendeur_organizationId_vendeurId_idx" ON "PermisVendeur"("organizationId", "vendeurId");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionPap_quoteId_key" ON "CommissionPap"("quoteId");

-- CreateIndex
CREATE INDEX "CommissionPap_organizationId_statut_idx" ON "CommissionPap"("organizationId", "statut");

-- CreateIndex
CREATE INDEX "CommissionPap_vendeurId_idx" ON "CommissionPap"("vendeurId");

-- CreateIndex
CREATE INDEX "ObjectifPap_organizationId_idx" ON "ObjectifPap"("organizationId");

-- CreateIndex
CREATE INDEX "CompetitionPap_organizationId_idx" ON "CompetitionPap"("organizationId");

-- CreateIndex
CREATE INDEX "Lead_categorieTravauxId_idx" ON "Lead"("categorieTravauxId");

-- CreateIndex
CREATE INDEX "Lead_vendeurPapId_idx" ON "Lead"("vendeurPapId");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_categorieTravauxId_fkey" FOREIGN KEY ("categorieTravauxId") REFERENCES "CategorieTravaux"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_vendeurPapId_fkey" FOREIGN KEY ("vendeurPapId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategorieTravaux" ADD CONSTRAINT "CategorieTravaux_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatutPorte" ADD CONSTRAINT "StatutPorte_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Porte" ADD CONSTRAINT "Porte_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Porte" ADD CONSTRAINT "Porte_statutId_fkey" FOREIGN KEY ("statutId") REFERENCES "StatutPorte"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cognage" ADD CONSTRAINT "Cognage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cognage" ADD CONSTRAINT "Cognage_porteId_fkey" FOREIGN KEY ("porteId") REFERENCES "Porte"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cognage" ADD CONSTRAINT "Cognage_vendeurId_fkey" FOREIGN KEY ("vendeurId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cognage" ADD CONSTRAINT "Cognage_statutId_fkey" FOREIGN KEY ("statutId") REFERENCES "StatutPorte"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Territoire" ADD CONSTRAINT "Territoire_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TerritoireAssignation" ADD CONSTRAINT "TerritoireAssignation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TerritoireAssignation" ADD CONSTRAINT "TerritoireAssignation_territoireId_fkey" FOREIGN KEY ("territoireId") REFERENCES "Territoire"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendeurPap" ADD CONSTRAINT "VendeurPap_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendeurPap" ADD CONSTRAINT "VendeurPap_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuartPap" ADD CONSTRAINT "QuartPap_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionVendeur" ADD CONSTRAINT "PositionVendeur_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PermisVendeur" ADD CONSTRAINT "PermisVendeur_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionPap" ADD CONSTRAINT "CommissionPap_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionPap" ADD CONSTRAINT "CommissionPap_vendeurId_fkey" FOREIGN KEY ("vendeurId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionPap" ADD CONSTRAINT "CommissionPap_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObjectifPap" ADD CONSTRAINT "ObjectifPap_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionPap" ADD CONSTRAINT "CompetitionPap_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : politique org_isolation sur les nouvelles tables d organisation.
SELECT public.rls_appliquer_organisation();
