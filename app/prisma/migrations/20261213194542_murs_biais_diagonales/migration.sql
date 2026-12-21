-- AlterTable
ALTER TABLE "MurPiece" ADD COLUMN     "capDeg" DOUBLE PRECISION,
ADD COLUMN     "capFixe" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ControlePiece" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ficheId" TEXT NOT NULL,
    "deMurId" TEXT NOT NULL,
    "aMurId" TEXT NOT NULL,
    "longueurMm" INTEGER,
    "longueurEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControlePiece_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ControlePiece_ficheId_idx" ON "ControlePiece"("ficheId");

-- CreateIndex
CREATE INDEX "ControlePiece_organizationId_idx" ON "ControlePiece"("organizationId");

-- AddForeignKey
ALTER TABLE "ControlePiece" ADD CONSTRAINT "ControlePiece_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlePiece" ADD CONSTRAINT "ControlePiece_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlePiece" ADD CONSTRAINT "ControlePiece_deMurId_fkey" FOREIGN KEY ("deMurId") REFERENCES "MurPiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControlePiece" ADD CONSTRAINT "ControlePiece_aMurId_fkey" FOREIGN KEY ("aMurId") REFERENCES "MurPiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
