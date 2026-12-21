-- Bons de commande de bout en bout (lot 6, L6-03, vague 17) : réception partielle, type (poste de l'engagé),
-- fournisseur du catalogue, émission. Ajouts seulement.
ALTER TYPE "PurchaseOrderStatus" ADD VALUE 'RECU_PARTIEL';

CREATE TYPE "PurchaseOrderType" AS ENUM ('MATERIAUX', 'SOUS_TRAITANCE', 'LOCATION');

ALTER TABLE "PurchaseOrder" ADD COLUMN "type" "PurchaseOrderType" NOT NULL DEFAULT 'MATERIAUX',
ADD COLUMN "vendorId" TEXT,
ADD COLUMN "note" TEXT,
ADD COLUMN "emisLe" TIMESTAMP(3),
ADD COLUMN "emisParId" TEXT,
ADD COLUMN "recuLe" TIMESTAMP(3);

ALTER TABLE "POLineItem" ADD COLUMN "shoppingItemId" TEXT,
ADD COLUMN "quantiteRecue" DECIMAL(12,2) NOT NULL DEFAULT 0;
