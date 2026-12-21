-- Lots I4 (Google Ads) / I3 (Meta) — liaisons des comptes pub par ACCÈS PARTENAIRE (plan chantiers/integrations/PLAN-INTEGRATIONS.md).
-- MIGRATION ADDITIVE : une table et deux types nouveaux, aucune donnée existante modifiée ni perdue.
-- Unicité : un numéro (compte Google, compte pub / page / pixel Meta) n'appartient qu'à UNE entreprise tant que sa
-- liaison vit (index unique (type, numeroActif) ; numeroActif = null une fois refusée ou retirée → le numéro se libère).
-- Retour : migrations-manuelles/2026-11-20-liaisons-pub-retour.sql AVANT de remettre l'image précédente.

-- CreateEnum
CREATE TYPE "TypeLiaisonPub" AS ENUM ('GOOGLE_ADS_CLIENT', 'META_COMPTE_PUB', 'META_PAGE', 'META_PIXEL');

-- CreateEnum
CREATE TYPE "EtatLiaisonPub" AS ENUM ('DEMANDEE', 'APPROUVEE', 'INVITATION_ENVOYEE', 'ACTIVE', 'REFUSEE', 'RETIREE');

-- CreateTable
CREATE TABLE "LiaisonPub" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" "TypeLiaisonPub" NOT NULL,
    "numero" TEXT NOT NULL,
    "numeroActif" TEXT,
    "etat" "EtatLiaisonPub" NOT NULL DEFAULT 'DEMANDEE',
    "nomCompte" TEXT,
    "proprietaire" TEXT,
    "demandeParId" TEXT,
    "demandeParNom" TEXT,
    "decideParNom" TEXT,
    "decideLe" TIMESTAMP(3),
    "motif" TEXT,
    "invitation" TEXT,
    "testLe" TIMESTAMP(3),
    "testOk" BOOLEAN,
    "testMessage" TEXT,
    "leadgenAbonne" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiaisonPub_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LiaisonPub_organizationId_type_idx" ON "LiaisonPub"("organizationId", "type");

-- CreateIndex
CREATE INDEX "LiaisonPub_etat_idx" ON "LiaisonPub"("etat");

-- CreateIndex
CREATE UNIQUE INDEX "LiaisonPub_type_numeroActif_key" ON "LiaisonPub"("type", "numeroActif");

-- AddForeignKey
ALTER TABLE "LiaisonPub" ADD CONSTRAINT "LiaisonPub_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Cohérence (hors schéma Prisma, invisible pour migrate diff) : numeroActif = numero tant que la liaison vit, null sinon.
ALTER TABLE "LiaisonPub" ADD CONSTRAINT "LiaisonPub_numero_actif_chk"
  CHECK (("etat" IN ('REFUSEE', 'RETIREE') AND "numeroActif" IS NULL) OR ("etat" NOT IN ('REFUSEE', 'RETIREE') AND "numeroActif" IS NOT NULL AND "numeroActif" = "numero"));

-- RLS de la nouvelle table d'organisation (T7.8).
SELECT public.rls_appliquer_organisation();
