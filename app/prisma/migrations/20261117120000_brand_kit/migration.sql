-- Module 13 §7 (T13.7) : image de marque par organisation (BrandKit). Additive : une table neuve.

-- CreateTable
CREATE TABLE "BrandKit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "logoDocumentId" TEXT,
    "logoSombreDocumentId" TEXT,
    "iconeDocumentId" TEXT,
    "couleurPrimaire" TEXT NOT NULL,
    "couleurSecondaire" TEXT,
    "couleurAccent" TEXT,
    "couleurTexteSurPrimaire" TEXT NOT NULL,
    "policeTitres" TEXT,
    "policeTexte" TEXT,
    "rayonBordure" TEXT,
    "tonCommunication" TEXT,
    "signatureCourriel" TEXT,
    "sourceDocumentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "extractionIa" JSONB,
    "nuances" JSONB,
    "valideLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandKit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BrandKit_organizationId_key" ON "BrandKit"("organizationId");

-- AddForeignKey
ALTER TABLE "BrandKit" ADD CONSTRAINT "BrandKit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Données : la marque ACTUELLE de Exemple (organisation opératrice) — mêmes valeurs que BRANDKIT_OPERATEUR
-- (src/lib/marque/marque.ts, test brand-kit.int.test.ts). Logos : ceux livrés avec le code (aucun dépôt).
INSERT INTO "BrandKit" ("id", "organizationId", "couleurPrimaire", "couleurSecondaire", "couleurAccent", "couleurTexteSurPrimaire",
  "policeTitres", "policeTexte", "rayonBordure", "tonCommunication", "signatureCourriel", "nuances", "valideLe", "createdAt", "updatedAt")
SELECT 'brandkit_org_principale', o."id", '#d04c6c', '#b23a58', '#e0346f', '#ffffff',
  'Montserrat', 'Outfit', '0.75rem', NULL, 'Exemple',
  '{"lavis": "#f8edf0", "infolettre.clair": "#f294aa", "infolettre.vif": "#fc4167", "documents.accent": "#db2777", "dossier.rose": "#E91E63", "dossier.fonce": "#BE185D", "dossier.profond": "#9B1B3F", "dossier.pale": "#FCE4EC", "dossier.tresPale": "#FDF2F5", "dossier.filet": "#E5D4DB"}'::jsonb,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Organization" o
WHERE o."id" = 'org_principale'
ON CONFLICT DO NOTHING;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit la politique org_isolation.
SELECT public.rls_appliquer_organisation();
