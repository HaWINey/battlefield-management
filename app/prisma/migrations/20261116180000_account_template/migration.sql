-- Étape 7 T7.9 (R6) : modèle de plan comptable de la plateforme (table NON scopée). Migration ADDITIVE :
-- aucune donnée de Exemple n'est modifiée (lecture seule de "Account").

-- CreateTable
CREATE TABLE "AccountTemplate" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "sousType" TEXT,
    "soldeNormal" "SoldeNormal" NOT NULL,
    "parentNumero" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountTemplate_numero_key" ON "AccountTemplate"("numero");

-- Données : le plan de Exemple (org_principale) SANS soldes ni écritures — seulement la structure des comptes
-- (numéro, nom, type, sous-type, solde normal, parent, actif, description). Id déterministe : rejouable.
INSERT INTO "AccountTemplate" ("id", "numero", "nom", "type", "sousType", "soldeNormal", "parentNumero", "actif", "description", "updatedAt")
SELECT 'acct_tpl_' || a."numero", a."numero", a."nom", a."type", a."sousType", a."soldeNormal", p."numero", a."actif", a."description", CURRENT_TIMESTAMP
FROM "Account" a
LEFT JOIN "Account" p ON p."id" = a."parentId"
WHERE a."organizationId" = 'org_principale'
ON CONFLICT ("numero") DO NOTHING;

-- Retour : migrations-manuelles/2026-11-16-t79-retour.sql
