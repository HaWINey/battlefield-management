-- CreateEnum
CREATE TYPE "SourceMesurePrise" AS ENUM ('RUBAN', 'LASER', 'DOIGT');

-- CreateTable
CREATE TABLE "MesurePrise" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ficheId" TEXT,
    "cible" TEXT NOT NULL,
    "mm" INTEGER,
    "texteBrut" TEXT,
    "source" "SourceMesurePrise" NOT NULL,
    "suite" TEXT NOT NULL,
    "appareil" TEXT,
    "prisParId" TEXT,
    "prisLe" TIMESTAMP(3) NOT NULL,
    "cleClient" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MesurePrise_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MesurePrise_cleClient_key" ON "MesurePrise"("cleClient");

-- CreateIndex
CREATE INDEX "MesurePrise_ficheId_prisLe_idx" ON "MesurePrise"("ficheId", "prisLe");

-- CreateIndex
CREATE INDEX "MesurePrise_organizationId_idx" ON "MesurePrise"("organizationId");

-- AddForeignKey
ALTER TABLE "MesurePrise" ADD CONSTRAINT "MesurePrise_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MesurePrise" ADD CONSTRAINT "MesurePrise_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MesurePrise" ADD CONSTRAINT "MesurePrise_prisParId_fkey" FOREIGN KEY ("prisParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
