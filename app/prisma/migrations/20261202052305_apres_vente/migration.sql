-- CreateEnum
CREATE TYPE "DemandeServiceStatut" AS ENUM ('NOUVELLE', 'PLANIFIEE', 'RESOLUE', 'REFUSEE');

-- CreateTable
CREATE TABLE "LeadEtapeChangement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "de" "LeadStage",
    "a" "LeadStage" NOT NULL,
    "le" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadEtapeChangement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemandeService" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "projectId" TEXT,
    "quoteId" TEXT,
    "titre" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'TELEPHONE',
    "statut" "DemandeServiceStatut" NOT NULL DEFAULT 'NOUVELLE',
    "garantie" TEXT NOT NULL DEFAULT 'A_EVALUER',
    "garantieLigne" TEXT,
    "garantieExpireLe" DATE,
    "couverte" BOOLEAN,
    "visiteLe" TIMESTAMP(3),
    "todoId" TEXT,
    "resolution" TEXT,
    "resolueLe" TIMESTAMP(3),
    "creeParNom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DemandeService_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadEtapeChangement_leadId_le_idx" ON "LeadEtapeChangement"("leadId", "le");

-- CreateIndex
CREATE INDEX "LeadEtapeChangement_organizationId_le_idx" ON "LeadEtapeChangement"("organizationId", "le");

-- CreateIndex
CREATE INDEX "DemandeService_organizationId_statut_idx" ON "DemandeService"("organizationId", "statut");

-- CreateIndex
CREATE INDEX "DemandeService_clientId_idx" ON "DemandeService"("clientId");

-- CreateIndex
CREATE INDEX "DemandeService_projectId_idx" ON "DemandeService"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "DemandeService_organizationId_numero_key" ON "DemandeService"("organizationId", "numero");

-- AddForeignKey
ALTER TABLE "LeadEtapeChangement" ADD CONSTRAINT "LeadEtapeChangement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadEtapeChangement" ADD CONSTRAINT "LeadEtapeChangement_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemandeService" ADD CONSTRAINT "DemandeService_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemandeService" ADD CONSTRAINT "DemandeService_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemandeService" ADD CONSTRAINT "DemandeService_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemandeService" ADD CONSTRAINT "DemandeService_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Après-vente lot A : historique des étapes des leads. Le déclencheur écrit une ligne à la création du lead et à chaque
-- CHANGEMENT d'étape, quel que soit le chemin du code (fiche, tableau, automatismes, connecteur). Une erreur d'écriture
-- de l'historique ne bloque JAMAIS la mise à jour du lead (avertissement seulement).
CREATE OR REPLACE FUNCTION public.lead_etape_historique() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."stage" IS DISTINCT FROM OLD."stage" THEN
    BEGIN
      INSERT INTO "LeadEtapeChangement" ("id", "organizationId", "leadId", "de", "a", "le")
      VALUES ('let_' || replace(gen_random_uuid()::text, '-', ''), NEW."organizationId", NEW."id",
              CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD."stage" END, NEW."stage", now());
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'lead_etape_historique : %', SQLERRM;
    END;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER lead_etape_historique AFTER INSERT OR UPDATE OF "stage" ON "Lead"
  FOR EACH ROW EXECUTE FUNCTION public.lead_etape_historique();

-- Point de départ : l'étape actuelle de chaque lead (le passé n'était pas gardé), datée de la mise en ligne.
INSERT INTO "LeadEtapeChangement" ("id", "organizationId", "leadId", "de", "a", "le")
SELECT 'let_' || replace(gen_random_uuid()::text, '-', ''), "organizationId", "id", NULL, "stage", now() FROM "Lead";

SELECT public.rls_appliquer_organisation();
