-- CreateTable
CREATE TABLE "VueSection" (
    "userId" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "vuJusqua" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VueSection_pkey" PRIMARY KEY ("userId","cle")
);

-- AddForeignKey
ALTER TABLE "VueSection" ADD CONSTRAINT "VueSection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

