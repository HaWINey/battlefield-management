-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "metaAdId" TEXT,
ADD COLUMN     "metaAdName" TEXT,
ADD COLUMN     "metaAdsetId" TEXT,
ADD COLUMN     "metaCampaignId" TEXT,
ADD COLUMN     "metaCampaignName" TEXT,
ADD COLUMN     "metaFormId" TEXT,
ADD COLUMN     "metaFormName" TEXT,
ADD COLUMN     "metaLeadId" TEXT;

-- CreateTable
CREATE TABLE "MetaCapiLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "metaLeadId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "eventTime" TIMESTAMP(3) NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'EN_ATTENTE',
    "essais" INTEGER NOT NULL DEFAULT 0,
    "prochainEssai" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "httpStatus" INTEGER,
    "reponse" TEXT,
    "test" BOOLEAN NOT NULL DEFAULT false,
    "origine" TEXT NOT NULL DEFAULT 'declencheur',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "envoyeAt" TIMESTAMP(3),

    CONSTRAINT "MetaCapiLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MetaCapiLog_statut_prochainEssai_idx" ON "MetaCapiLog"("statut", "prochainEssai");

-- CreateIndex
CREATE INDEX "MetaCapiLog_organizationId_createdAt_idx" ON "MetaCapiLog"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MetaCapiLog_organizationId_leadId_eventName_key" ON "MetaCapiLog"("organizationId", "leadId", "eventName");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_metaLeadId_key" ON "Lead"("metaLeadId");

-- CreateIndex
CREATE INDEX "Lead_organizationId_metaAdId_idx" ON "Lead"("organizationId", "metaAdId");

-- AddForeignKey
ALTER TABLE "MetaCapiLog" ADD CONSTRAINT "MetaCapiLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaCapiLog" ADD CONSTRAINT "MetaCapiLog_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Reprise des leads Meta déjà importés (identifiants jusqu'ici dans qualificationData).
UPDATE "Lead" SET
  "metaLeadId"       = "qualificationData"->>'meta_leadgen_id',
  "metaAdId"         = NULLIF("qualificationData"->>'meta_ad_id', ''),
  "metaAdName"       = NULLIF("qualificationData"->>'meta_ad_name', ''),
  "metaCampaignId"   = NULLIF("qualificationData"->>'meta_campaign_id', ''),
  "metaCampaignName" = NULLIF("qualificationData"->>'meta_campaign_name', ''),
  "metaFormId"       = NULLIF("qualificationData"->>'meta_form_id', '')
WHERE "qualificationData"->>'meta_leadgen_id' IS NOT NULL AND "metaLeadId" IS NULL;

-- Ensemble de la pub (pas gardé avant) : repris de la structure synchronisée (AdEntity).
UPDATE "Lead" l SET "metaAdsetId" = e."adsetId"
FROM "AdEntity" e
WHERE l."metaAdId" IS NOT NULL AND l."metaAdsetId" IS NULL
  AND e."organizationId" = l."organizationId" AND e.platform = 'META' AND e.level = 'AD' AND e."externalId" = l."metaAdId";

-- Libellé envoyé à Meta pour chaque étape (stable : Meta s'en sert pour l'« étape de qualité »).
-- Même table que ETAPES_CAPI dans src/lib/marketing/capi-crm.ts (test qui compare les deux).
CREATE OR REPLACE FUNCTION public.meta_capi_nom_etape(etape text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE etape
    WHEN 'NOUVEAU'    THEN 'Lead'
    WHEN 'CONTACTE'   THEN 'Contacte'
    WHEN 'RDV_BOOKE'  THEN 'RDV_booke'
    WHEN 'SOUMISSION' THEN 'Soumission'
    WHEN 'EN_ATTENTE' THEN 'En_attente'
    WHEN 'PAS_SUR'    THEN 'Pas_sur'
    WHEN 'PLUS_TARD'  THEN 'Plus_tard'
    WHEN 'A_RELANCER' THEN 'A_relancer'
    WHEN 'GAGNE'      THEN 'Gagne'
    WHEN 'EN_COURS'   THEN 'En_cours'
    WHEN 'FINI'       THEN 'Fini'
    WHEN 'PERDU'      THEN 'Perdu'
    ELSE NULL END
$$;

-- File de la Conversions API pour le CRM : chaque lead Meta (metaLeadId) qui arrive ou change d'étape ajoute une
-- ligne EN_ATTENTE (une seule par lead et par libellé). En base plutôt que dans le code : AUCUN chemin de
-- changement d'étape (fiche, tableau, IA, MCP, SQL) ne peut être oublié, et l'envoi ne bloque jamais le CRM.
CREATE OR REPLACE FUNCTION public.meta_capi_etape() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."metaLeadId" IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD."metaLeadId" IS NOT NULL AND NEW.stage IS NOT DISTINCT FROM OLD.stage THEN RETURN NEW; END IF;
  -- Nouveau lead Meta (création, ou lead existant fusionné avec un lead Meta) : l'événement brut « Lead » d'abord.
  IF TG_OP = 'INSERT' OR OLD."metaLeadId" IS NULL THEN
    INSERT INTO "MetaCapiLog"(id, "organizationId", "leadId", "metaLeadId", stage, "eventName", "eventTime")
    VALUES ('capi_' || md5(random()::text || clock_timestamp()::text), NEW."organizationId", NEW.id, NEW."metaLeadId", 'NOUVEAU', 'Lead', now())
    ON CONFLICT ("organizationId", "leadId", "eventName") DO NOTHING;
  END IF;
  IF NEW.stage::text <> 'NOUVEAU' THEN
    INSERT INTO "MetaCapiLog"(id, "organizationId", "leadId", "metaLeadId", stage, "eventName", "eventTime")
    VALUES ('capi_' || md5(random()::text || clock_timestamp()::text), NEW."organizationId", NEW.id, NEW."metaLeadId",
            NEW.stage::text, public.meta_capi_nom_etape(NEW.stage::text), now())
    ON CONFLICT ("organizationId", "leadId", "eventName") DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER meta_capi_etape
AFTER INSERT OR UPDATE OF stage, "metaLeadId" ON "Lead"
FOR EACH ROW EXECUTE FUNCTION public.meta_capi_etape();

-- RLS (T7.8) : politique org_isolation sur la nouvelle table d'organisation.
SELECT public.rls_appliquer_organisation();
