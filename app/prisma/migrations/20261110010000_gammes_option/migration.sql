-- 3 gammes (Économique / Standard / Haut de gamme) : options d'une même gamme reliées par un groupe — additive
ALTER TABLE "EstimateOption" ADD COLUMN "gamme" TEXT;
ALTER TABLE "EstimateOption" ADD COLUMN "groupeGamme" TEXT;
