-- Migration 2026-10-15 : type de soumission (extérieur / rénovation intérieure).
-- Généré par : prisma migrate diff --from-url <base> --to-schema-datamodel prisma/schema.prisma --script
-- Approuvé par l'admin le 2026-10-15 (CREATE TYPE + ADD COLUMN facultative sans défaut, aucune mise à jour de ligne).
-- NON APPLIQUÉ en production. Application : sauvegarde fraîche, puis
--   psql -v ON_ERROR_STOP=1 --single-transaction -f <ce fichier>, puis écart vérifié vide.

-- CreateEnum
CREATE TYPE "TypeSoumission" AS ENUM ('EXTERIEUR', 'RENOVATION_INTERIEURE');

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "typeSoumission" "TypeSoumission";

