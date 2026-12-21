-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "cotesPhoto" JSONB;

-- AlterTable
ALTER TABLE "FichePiece" ADD COLUMN     "controleCoches" JSONB,
ADD COLUMN     "releveFige" JSONB,
ADD COLUMN     "releveTermineLe" TIMESTAMP(3),
ADD COLUMN     "releveTermineParId" TEXT;

-- AlterTable
ALTER TABLE "MesurePrise" ADD COLUMN     "angleDeg" DOUBLE PRECISION,
ADD COLUMN     "detail" JSONB,
ADD COLUMN     "enDirect" BOOLEAN,
ADD COLUMN     "genre" TEXT,
ADD COLUMN     "groupe" INTEGER,
ADD COLUMN     "lettre" TEXT,
ADD COLUMN     "mesureUuid" TEXT,
ADD COLUMN     "outilId" TEXT,
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "trame" TEXT,
ADD COLUMN     "transport" TEXT,
ADD COLUMN     "um" INTEGER;

-- CreateTable
CREATE TABLE "OutilMesure" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "identifiant" TEXT NOT NULL,
    "identifiantSource" TEXT NOT NULL DEFAULT 'navigateur',
    "typeAppareil" INTEGER,
    "produit" TEXT NOT NULL,
    "nom" TEXT,
    "micrologiciel" TEXT,
    "versionProtocole" INTEGER,
    "pile" INTEGER,
    "derniereConnexion" TIMESTAMP(3) NOT NULL,
    "derniereConnexionParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutilMesure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanMaison" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "clientId" TEXT,
    "leadId" TEXT,
    "projectId" TEXT,
    "etages" JSONB NOT NULL DEFAULT '[]',
    "nordDeg" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanMaison_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PiecePlanMaison" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "ficheId" TEXT NOT NULL,
    "etageId" TEXT NOT NULL,
    "xMm" INTEGER NOT NULL DEFAULT 0,
    "yMm" INTEGER NOT NULL DEFAULT 0,
    "rotationDeg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "miroir" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PiecePlanMaison_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GabaritPiece" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "type" "TypePiece" NOT NULL,
    "contenu" JSONB NOT NULL,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GabaritPiece_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControleInstallation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ficheId" TEXT NOT NULL,
    "nom" TEXT,
    "reference" TEXT NOT NULL,
    "toleranceMm" INTEGER NOT NULL,
    "mesures" JSONB NOT NULL,
    "resultat" JSONB NOT NULL,
    "verdict" TEXT NOT NULL,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControleInstallation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutilMesure_organizationId_idx" ON "OutilMesure"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "OutilMesure_organizationId_identifiant_key" ON "OutilMesure"("organizationId", "identifiant");

-- CreateIndex
CREATE INDEX "PlanMaison_clientId_idx" ON "PlanMaison"("clientId");

-- CreateIndex
CREATE INDEX "PlanMaison_leadId_idx" ON "PlanMaison"("leadId");

-- CreateIndex
CREATE INDEX "PlanMaison_projectId_idx" ON "PlanMaison"("projectId");

-- CreateIndex
CREATE INDEX "PlanMaison_organizationId_idx" ON "PlanMaison"("organizationId");

-- CreateIndex
CREATE INDEX "PiecePlanMaison_ficheId_idx" ON "PiecePlanMaison"("ficheId");

-- CreateIndex
CREATE INDEX "PiecePlanMaison_organizationId_idx" ON "PiecePlanMaison"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PiecePlanMaison_planId_ficheId_key" ON "PiecePlanMaison"("planId", "ficheId");

-- CreateIndex
CREATE INDEX "GabaritPiece_organizationId_idx" ON "GabaritPiece"("organizationId");

-- CreateIndex
CREATE INDEX "ControleInstallation_ficheId_createdAt_idx" ON "ControleInstallation"("ficheId", "createdAt");

-- CreateIndex
CREATE INDEX "ControleInstallation_organizationId_idx" ON "ControleInstallation"("organizationId");

-- CreateIndex
CREATE INDEX "MesurePrise_outilId_mesureUuid_idx" ON "MesurePrise"("outilId", "mesureUuid");

-- AddForeignKey
ALTER TABLE "OutilMesure" ADD CONSTRAINT "OutilMesure_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanMaison" ADD CONSTRAINT "PlanMaison_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanMaison" ADD CONSTRAINT "PlanMaison_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanMaison" ADD CONSTRAINT "PlanMaison_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanMaison" ADD CONSTRAINT "PlanMaison_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PiecePlanMaison" ADD CONSTRAINT "PiecePlanMaison_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PiecePlanMaison" ADD CONSTRAINT "PiecePlanMaison_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlanMaison"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PiecePlanMaison" ADD CONSTRAINT "PiecePlanMaison_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GabaritPiece" ADD CONSTRAINT "GabaritPiece_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControleInstallation" ADD CONSTRAINT "ControleInstallation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControleInstallation" ADD CONSTRAINT "ControleInstallation_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControleInstallation" ADD CONSTRAINT "ControleInstallation_creeParId_fkey" FOREIGN KEY ("creeParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- RLS des nouvelles tables d organisation (T7.8).
SELECT public.rls_appliquer_organisation();
