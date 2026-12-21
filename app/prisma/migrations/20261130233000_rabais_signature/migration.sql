-- Rabais de signature rapide (décompte sur la page de signature) : réglage de l'entreprise (désactivé par défaut),
-- remplaçable par soumission, figé à l'envoi, montant accordé noté à la signature. ADDITIVE.
-- Retour : (notes internes)
-- AlterTable
ALTER TABLE "OrganizationSettings" ADD COLUMN     "rabaisSignatureActif" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rabaisSignatureHeures" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "rabaisSignatureType" TEXT NOT NULL DEFAULT 'POURCENTAGE',
ADD COLUMN     "rabaisSignatureValeur" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "rabaisActif" BOOLEAN,
ADD COLUMN     "rabaisHeures" INTEGER,
ADD COLUMN     "rabaisType" TEXT,
ADD COLUMN     "rabaisValeur" DECIMAL(10,2),
ADD COLUMN     "rabaisDebutLe" TIMESTAMP(3),
ADD COLUMN     "rabaisFinLe" TIMESTAMP(3),
ADD COLUMN     "rabaisSigneHt" DECIMAL(12,2);
