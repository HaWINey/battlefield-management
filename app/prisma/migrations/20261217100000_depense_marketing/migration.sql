-- L7-08 (lot 7, vague 5) : dépenses marketing saisies à la main (pancartes, salon…) pour la page Rendement.
-- Migration ADDITIVE. Retour : DROP TABLE "DepenseMarketing"; (aucune autre table ne la référence).

-- CreateTable
CREATE TABLE "DepenseMarketing" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "montant" DECIMAL(12,2) NOT NULL,
    "date" DATE NOT NULL,
    "note" TEXT,
    "creeParId" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "supprimeLe" TIMESTAMP(3),

    CONSTRAINT "DepenseMarketing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DepenseMarketing_organizationId_date_idx" ON "DepenseMarketing"("organizationId", "date");

-- AddForeignKey
ALTER TABLE "DepenseMarketing" ADD CONSTRAINT "DepenseMarketing_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
