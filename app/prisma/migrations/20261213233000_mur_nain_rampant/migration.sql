-- Relevé : mur nain + rampant (combles). Ajouts seulement.
ALTER TYPE "GenreMur" ADD VALUE 'NAIN';
ALTER TABLE "MurPiece" ADD COLUMN "rampantMm" INTEGER;
