-- L4-06 (lot 4, vague 3) : boîte « À répondre » — fils marqués « traités » (un par canal + référence).
-- Migration ADDITIVE. Retour : DROP TABLE "MessageTraite"; (aucune autre table ne la référence).

-- CreateTable
CREATE TABLE "MessageTraite" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "canal" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "traiteLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,

    CONSTRAINT "MessageTraite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MessageTraite_organizationId_canal_refId_key" ON "MessageTraite"("organizationId", "canal", "refId");

-- AddForeignKey
ALTER TABLE "MessageTraite" ADD CONSTRAINT "MessageTraite_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (T7.8) : la nouvelle table d'organisation reçoit sa politique.
SELECT public.rls_appliquer_organisation();
