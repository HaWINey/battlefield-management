-- L2A-37 (lot 2a, vague 1c) : touches des leads — chaque arrivée d'une personne garde sa provenance (attribution des pubs
-- par contact, la fusion de leads ne perd plus l'origine). Migration ADDITIVE.
-- Retour : DROP TABLE "LeadTouche"; (aucune autre table touchée ni référencée).

-- CreateTable
CREATE TABLE "LeadTouche" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,
    "canal" TEXT,
    "metaAdId" TEXT,
    "metaCampaignId" TEXT,
    "gclid" TEXT,
    "utm" JSONB,
    "siteVueId" TEXT,

    CONSTRAINT "LeadTouche_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadTouche_organizationId_date_idx" ON "LeadTouche"("organizationId", "date");

-- CreateIndex
CREATE INDEX "LeadTouche_leadId_idx" ON "LeadTouche"("leadId");

-- AddForeignKey
ALTER TABLE "LeadTouche" ADD CONSTRAINT "LeadTouche_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadTouche" ADD CONSTRAINT "LeadTouche_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Reprise (insertion seulement) : une touche par lead existant, datée de sa création, avec sa source et ses colonnes Meta
-- actuelles. Les gclid / utm du formulaire guide (qualificationData.attribution) sont repris quand ils existent.
INSERT INTO "LeadTouche" ("id", "organizationId", "leadId", "date", "source", "canal", "metaAdId", "metaCampaignId", "gclid", "utm")
SELECT 'touche_' || replace(gen_random_uuid()::text, '-', ''), l."organizationId", l.id, l."createdAt",
       coalesce(l.source::text, 'INCONNU'), 'reprise', l."metaAdId", l."metaCampaignId",
       nullif(l."qualificationData"->'attribution'->>'gclid', ''),
       CASE WHEN jsonb_typeof(l."qualificationData"->'attribution') = 'object'
            THEN (SELECT jsonb_object_agg(k, v) FROM jsonb_each(l."qualificationData"->'attribution') AS e(k, v) WHERE k LIKE 'utm\_%')
       END
FROM "Lead" l;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
