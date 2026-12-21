-- Vague 21 (L9-07) : feuille de temps d'équipe d'un chantier pour un jour (heures par membre, quantités posées par
-- tâche). Migration ADDITIVE (deux tables nouvelles). Retour :
--   DROP TABLE "FeuilleEquipeLigne";
--   DROP TABLE "FeuilleEquipe";
-- (aucune autre table ne les référence ; les observations de productivité créées à l'approbation restent valides).

-- CreateTable
CREATE TABLE "FeuilleEquipe" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "jour" DATE NOT NULL,
    "chefId" TEXT NOT NULL,
    "note" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'BROUILLON',
    "soumiseLe" TIMESTAMP(3),
    "approuveeParId" TEXT,
    "approuveeLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeuilleEquipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeuilleEquipeLigne" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "feuilleId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "resourceId" TEXT,
    "userId" TEXT,
    "scheduleTaskId" TEXT,
    "heures" DECIMAL(6,2),
    "quantite" DECIMAL(12,4),
    "unite" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeuilleEquipeLigne_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FeuilleEquipe_organizationId_projectId_jour_key" ON "FeuilleEquipe"("organizationId", "projectId", "jour");

-- CreateIndex
CREATE INDEX "FeuilleEquipe_organizationId_jour_idx" ON "FeuilleEquipe"("organizationId", "jour");

-- CreateIndex
CREATE INDEX "FeuilleEquipeLigne_feuilleId_idx" ON "FeuilleEquipeLigne"("feuilleId");

-- CreateIndex
CREATE INDEX "FeuilleEquipeLigne_organizationId_scheduleTaskId_idx" ON "FeuilleEquipeLigne"("organizationId", "scheduleTaskId");

-- AddForeignKey
ALTER TABLE "FeuilleEquipe" ADD CONSTRAINT "FeuilleEquipe_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeuilleEquipe" ADD CONSTRAINT "FeuilleEquipe_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeuilleEquipeLigne" ADD CONSTRAINT "FeuilleEquipeLigne_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeuilleEquipeLigne" ADD CONSTRAINT "FeuilleEquipeLigne_feuilleId_fkey" FOREIGN KEY ("feuilleId") REFERENCES "FeuilleEquipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : politique org_isolation sur les nouvelles tables d'organisation.
SELECT public.rls_appliquer_organisation();
