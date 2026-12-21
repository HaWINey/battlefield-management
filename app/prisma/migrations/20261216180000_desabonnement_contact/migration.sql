-- L1-01 (lot 1, vague 4) : garde d'envoi — désabonnements par numéro (10 derniers chiffres) et par adresse (minuscules).
-- Migration ADDITIVE. Retour : DROP TABLE "DesabonnementContact"; DROP TYPE "CanalDesabonnement"; (aucune autre table
-- ne la référence ; Lead.optOut et les emailOptOut restent écrits comme avant).

-- CreateEnum
CREATE TYPE "CanalDesabonnement" AS ENUM ('SMS', 'COURRIEL');

-- CreateTable
CREATE TABLE "DesabonnementContact" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "canal" "CanalDesabonnement" NOT NULL,
    "valeur" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "motRecu" TEXT,
    "leadId" TEXT,
    "clientId" TEXT,
    "creeParId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retireLe" TIMESTAMP(3),
    "retireParId" TEXT,

    CONSTRAINT "DesabonnementContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DesabonnementContact_organizationId_canal_valeur_key" ON "DesabonnementContact"("organizationId", "canal", "valeur");

-- AddForeignKey
ALTER TABLE "DesabonnementContact" ADD CONSTRAINT "DesabonnementContact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Remplissage initial (insertion seulement) :
-- 1) chaque Lead.optOut = true → ligne SMS (téléphone du lead, sinon son chatGuid), un numéro par organisation.
INSERT INTO "DesabonnementContact" ("id", "organizationId", "canal", "valeur", "source", "leadId", "createdAt")
SELECT DISTINCT ON (x."organizationId", x.valeur)
       'desab_' || replace(gen_random_uuid()::text, '-', ''), x."organizationId", 'SMS'::"CanalDesabonnement", x.valeur,
       'reprise Lead.optOut', x.id, x."updatedAt"
FROM (
  SELECT l.id, l."organizationId", l."updatedAt",
         right(regexp_replace(coalesce(nullif(l.phone, ''), l."chatGuid", ''), '\D', '', 'g'), 10) AS valeur
  FROM "Lead" l
  WHERE l."optOut" = true
) x
WHERE length(x.valeur) = 10
ORDER BY x."organizationId", x.valeur, x."updatedAt" DESC
ON CONFLICT ("organizationId", "canal", "valeur") DO NOTHING;

-- 2) chaque Client | Referrer | SousTraitant.emailOptOut = true → ligne COURRIEL.
INSERT INTO "DesabonnementContact" ("id", "organizationId", "canal", "valeur", "source", "clientId")
SELECT DISTINCT ON (c."organizationId", lower(trim(c.email)))
       'desab_' || replace(gen_random_uuid()::text, '-', ''), c."organizationId", 'COURRIEL'::"CanalDesabonnement",
       lower(trim(c.email)), 'reprise Client.emailOptOut', c.id
FROM "Client" c
WHERE c."emailOptOut" = true AND coalesce(trim(c.email), '') LIKE '%@%'
ON CONFLICT ("organizationId", "canal", "valeur") DO NOTHING;

INSERT INTO "DesabonnementContact" ("id", "organizationId", "canal", "valeur", "source")
SELECT DISTINCT ON (r."organizationId", lower(trim(r.email)))
       'desab_' || replace(gen_random_uuid()::text, '-', ''), r."organizationId", 'COURRIEL'::"CanalDesabonnement",
       lower(trim(r.email)), 'reprise Referrer.emailOptOut'
FROM "Referrer" r
WHERE r."emailOptOut" = true AND coalesce(trim(r.email), '') LIKE '%@%'
ON CONFLICT ("organizationId", "canal", "valeur") DO NOTHING;

INSERT INTO "DesabonnementContact" ("id", "organizationId", "canal", "valeur", "source")
SELECT DISTINCT ON (s."organizationId", lower(trim(s.email)))
       'desab_' || replace(gen_random_uuid()::text, '-', ''), s."organizationId", 'COURRIEL'::"CanalDesabonnement",
       lower(trim(s.email)), 'reprise SousTraitant.emailOptOut'
FROM "SousTraitant" s
WHERE s."emailOptOut" = true AND coalesce(trim(s.email), '') LIKE '%@%'
ON CONFLICT ("organizationId", "canal", "valeur") DO NOTHING;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
