-- Audit « 2e organisation », lot 11 (F1) — canaux ENTRANTS par compagnie (lib/organisation/canaux.ts).
-- ADDITIVE : une table et un type nouveaux, aucune donnée existante touchée. AUCUN semis ici (ni numéro ni secret) :
-- tant que Exemple n'a aucune ligne d'un type, ses canaux du .env (numéro Twilio, page Meta, site) lui restent attribués
-- par le code (comportement d'avant, rendu explicite). Un canal n'appartient qu'à UNE compagnie : unique (type, valeur).
-- Retour :
--   DROP TABLE IF EXISTS "CanalEntrant";
--   DROP TYPE IF EXISTS "TypeCanalEntrant";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261221110000_canaux_entrants';

-- CreateEnum
CREATE TYPE "TypeCanalEntrant" AS ENUM ('TWILIO_NUMERO', 'SITE_ORIGINE', 'CHATBOTX_COMPTE', 'META_PAGE', 'GMAIL_BOITE');

-- CreateTable
CREATE TABLE "CanalEntrant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" "TypeCanalEntrant" NOT NULL,
    "valeur" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CanalEntrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CanalEntrant_type_valeur_key" ON "CanalEntrant"("type", "valeur");

-- CreateIndex
CREATE INDEX "CanalEntrant_organizationId_type_idx" ON "CanalEntrant"("organizationId", "type");

-- AddForeignKey
ALTER TABLE "CanalEntrant" ADD CONSTRAINT "CanalEntrant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS de la nouvelle table d'organisation (T7.8).
SELECT public.rls_appliquer_organisation();
