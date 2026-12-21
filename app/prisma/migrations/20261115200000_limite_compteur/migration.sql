-- CreateTable
CREATE TABLE "LimiteCompteur" (
    "cle" TEXT NOT NULL,
    "compte" INTEGER NOT NULL DEFAULT 0,
    "expireAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LimiteCompteur_pkey" PRIMARY KEY ("cle")
);

-- CreateIndex
CREATE INDEX "LimiteCompteur_expireAt_idx" ON "LimiteCompteur"("expireAt");
