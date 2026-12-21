-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Membership_organizationId_idx" ON "Membership"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_userId_organizationId_key" ON "Membership"("userId", "organizationId");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Données (étape 7 T7.1) : chaque utilisateur existant devient membre de l'organisation opératrice
-- (org_principale, créée par 20261115213517_organisation) avec son rôle actuel. Id déterministe : rejouable.
INSERT INTO "Membership" ("id", "userId", "organizationId", "role", "actif", "updatedAt")
SELECT 'mbr_' || u."id", u."id", 'org_principale', u."role", true, CURRENT_TIMESTAMP
FROM "User" u
ON CONFLICT ("userId", "organizationId") DO NOTHING;

-- Retour : DROP TABLE "Membership";
