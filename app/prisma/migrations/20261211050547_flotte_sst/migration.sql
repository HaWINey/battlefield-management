-- CreateEnum
CREATE TYPE "VehicleMaintenanceType" AS ENUM ('HUILE', 'PNEUS', 'ANTIROUILLE', 'FREINS', 'TRANSMISSION', 'LIQUIDES', 'REPARATION', 'AUTRE');

-- CreateEnum
CREATE TYPE "AccidentStatut" AS ENUM ('BROUILLON', 'SOUMIS', 'TRAITE');

-- CreateEnum
CREATE TYPE "SstType" AS ENUM ('ACCIDENT', 'MALAISE', 'INCIDENT');

-- CreateEnum
CREATE TYPE "SstSuite" AS ENUM ('RETOUR_TRAVAIL', 'CLINIQUE_HOPITAL', 'DOMICILE');

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "assureur" TEXT,
ADD COLUMN     "capaciteRemorquageLb" INTEGER,
ADD COLUMN     "chargeUtileLb" INTEGER,
ADD COLUMN     "conducteurHabituelId" TEXT,
ADD COLUMN     "coupleEcrousLbPi" INTEGER,
ADD COLUMN     "emplacementTraceur" TEXT,
ADD COLUMN     "equipement" JSONB,
ADD COLUMN     "filtreHuile" TEXT,
ADD COLUMN     "garageNom" TEXT,
ADD COLUMN     "garageTelephone" TEXT,
ADD COLUMN     "hauteurHorsToutMm" INTEGER,
ADD COLUMN     "huileQuantiteL" DECIMAL(6,2),
ADD COLUMN     "huileType" TEXT,
ADD COLUMN     "intervallesEntretien" JSONB,
ADD COLUMN     "ligneReclamation" TEXT,
ADD COLUMN     "liquideFreins" TEXT,
ADD COLUMN     "liquideRefroidissement" TEXT,
ADD COLUMN     "moteur" TEXT,
ADD COLUMN     "numeroPolice" TEXT,
ADD COLUMN     "numeroUnite" TEXT,
ADD COLUMN     "pneusDimension" TEXT,
ADD COLUMN     "pneusPressionPsi" INTEGER,
ADD COLUMN     "poidsBouleMaxLb" INTEGER,
ADD COLUMN     "rapportPont" TEXT,
ADD COLUMN     "rouage" TEXT,
ADD COLUMN     "transmission" TEXT;

-- CreateTable
CREATE TABLE "VehicleMaintenance" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "odometre" INTEGER,
    "type" "VehicleMaintenanceType" NOT NULL,
    "description" TEXT,
    "vendorId" TEXT,
    "garageNom" TEXT,
    "cout" DECIMAL(12,2),
    "expenseId" TEXT,
    "billId" TEXT,
    "documentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "prochainKm" INTEGER,
    "prochaineDate" TIMESTAMP(3),
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleMaintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleInspection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "semaine" TEXT NOT NULL,
    "odometre" INTEGER,
    "faitParId" TEXT,
    "points" JSONB NOT NULL,
    "documentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "problemeSignale" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleAccident" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "date" TIMESTAMP(3),
    "heure" TEXT,
    "lieu" TEXT,
    "conducteurId" TEXT,
    "conducteurNom" TEXT,
    "passagers" TEXT,
    "meteoChaussee" TEXT,
    "remorqueAttelee" BOOLEAN NOT NULL DEFAULT false,
    "autreConducteur" TEXT,
    "autreTelephone" TEXT,
    "autrePermis" TEXT,
    "autreProprietaire" TEXT,
    "autreVehicule" TEXT,
    "autrePlaque" TEXT,
    "autreAssureur" TEXT,
    "autrePolice" TEXT,
    "policeSurPlace" BOOLEAN NOT NULL DEFAULT false,
    "numeroEvenement" TEXT,
    "agent" TEXT,
    "blesses" BOOLEAN NOT NULL DEFAULT false,
    "blessesDetail" TEXT,
    "temoins" JSONB,
    "description" TEXT,
    "dommages" TEXT,
    "documentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "constatRempli" BOOLEAN NOT NULL DEFAULT false,
    "camionRemorque" BOOLEAN NOT NULL DEFAULT false,
    "statut" "AccidentStatut" NOT NULL DEFAULT 'BROUILLON',
    "signedName" TEXT,
    "signedAt" TIMESTAMP(3),
    "signatureImage" TEXT,
    "soumisLe" TIMESTAMP(3),
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleAccident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistreSst" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "type" "SstType" NOT NULL,
    "resourceId" TEXT,
    "travailleurUserId" TEXT,
    "travailleurNom" TEXT NOT NULL,
    "poste" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "heure" TEXT,
    "projectId" TEXT,
    "lieu" TEXT,
    "description" TEXT NOT NULL,
    "blessure" TEXT,
    "premiersSecours" TEXT,
    "suite" "SstSuite",
    "transportPar" TEXT,
    "secouristeId" TEXT,
    "secouristeNom" TEXT,
    "temoin" TEXT,
    "arretTravail" BOOLEAN NOT NULL DEFAULT false,
    "casGraves" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "suivi" JSONB,
    "accidentId" TEXT,
    "signedName" TEXT,
    "signedAt" TIMESTAMP(3),
    "signedIp" TEXT,
    "signatureImage" TEXT,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistreSst_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistreSstNote" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "registreId" TEXT NOT NULL,
    "texte" TEXT NOT NULL,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistreSstNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnqueteSst" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "registreId" TEXT,
    "accidentId" TEXT,
    "faits" TEXT,
    "causesTache" TEXT,
    "causesOrganisation" TEXT,
    "correctifs" JSONB,
    "enqueteParId" TEXT,
    "signedName" TEXT,
    "signedAt" TIMESTAMP(3),
    "signatureImage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EnqueteSst_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleMaintenance_organizationId_vehicleId_date_idx" ON "VehicleMaintenance"("organizationId", "vehicleId", "date");

-- CreateIndex
CREATE INDEX "VehicleInspection_organizationId_semaine_idx" ON "VehicleInspection"("organizationId", "semaine");

-- CreateIndex
CREATE INDEX "VehicleInspection_vehicleId_date_idx" ON "VehicleInspection"("vehicleId", "date");

-- CreateIndex
CREATE INDEX "VehicleAccident_organizationId_statut_idx" ON "VehicleAccident"("organizationId", "statut");

-- CreateIndex
CREATE INDEX "RegistreSst_organizationId_date_idx" ON "RegistreSst"("organizationId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "RegistreSst_organizationId_numero_key" ON "RegistreSst"("organizationId", "numero");

-- CreateIndex
CREATE INDEX "RegistreSstNote_registreId_idx" ON "RegistreSstNote"("registreId");

-- CreateIndex
CREATE INDEX "EnqueteSst_organizationId_idx" ON "EnqueteSst"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_organizationId_numeroUnite_key" ON "Vehicle"("organizationId", "numeroUnite");

-- AddForeignKey
ALTER TABLE "VehicleMaintenance" ADD CONSTRAINT "VehicleMaintenance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleMaintenance" ADD CONSTRAINT "VehicleMaintenance_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleInspection" ADD CONSTRAINT "VehicleInspection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleInspection" ADD CONSTRAINT "VehicleInspection_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAccident" ADD CONSTRAINT "VehicleAccident_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAccident" ADD CONSTRAINT "VehicleAccident_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistreSst" ADD CONSTRAINT "RegistreSst_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistreSstNote" ADD CONSTRAINT "RegistreSstNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistreSstNote" ADD CONSTRAINT "RegistreSstNote_registreId_fkey" FOREIGN KEY ("registreId") REFERENCES "RegistreSst"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnqueteSst" ADD CONSTRAINT "EnqueteSst_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnqueteSst" ADD CONSTRAINT "EnqueteSst_registreId_fkey" FOREIGN KEY ("registreId") REFERENCES "RegistreSst"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RLS (T7.8) : les nouvelles tables d'organisation reçoivent leur politique.
SELECT public.rls_appliquer_organisation();
