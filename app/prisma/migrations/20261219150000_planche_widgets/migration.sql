-- Vague 18 (widgets) : planche de widgets d'une personne, par écran (« bureau » | « telephone »).
-- Migration ADDITIVE. Retour : DROP TABLE "PlancheWidgets"; (aucune autre table ne la référence).

-- CreateTable
CREATE TABLE "PlancheWidgets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ecran" TEXT NOT NULL,
    "widgets" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlancheWidgets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlancheWidgets_organizationId_userId_ecran_key" ON "PlancheWidgets"("organizationId", "userId", "ecran");

-- AddForeignKey
ALTER TABLE "PlancheWidgets" ADD CONSTRAINT "PlancheWidgets_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
