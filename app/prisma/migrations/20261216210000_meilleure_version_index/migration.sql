-- L2B-49 (lot 2b, vague 3) : migration unique d'index et de contraintes, AJOUTS SEULEMENT (aucune colonne, aucune table).
-- SQL identique à `prisma migrate diff` (schéma d'avant → schéma d'après). Pas de CONCURRENTLY (transaction Prisma) :
-- verrou d'écriture bref sur chaque table pendant la création (AdresseRef : ~466 000 lignes, quelques secondes).
-- Écartés : index uniques partiels et index d'expression (le contrôle d'écart au démarrage refuserait l'image).
-- Colonnes Project.suiviVersion (Q-5) et jourAncre (Q-3) NON ajoutées : décisions de l'admin en attente.
--
-- Pré-vérifications sur la prod AVANT la bascule (lecture seule ; les deux doivent rendre 0 ligne) :
--   SELECT "providerId", count(*) FROM "LeadMessage" WHERE "providerId" IS NOT NULL GROUP BY 1 HAVING count(*) > 1;
--   SELECT "organizationId", numero, count(*) FROM "PurchaseOrder" GROUP BY 1, 2 HAVING count(*) > 1;
--
-- Retour (à lancer AVANT de redémarrer une image d'avant cette migration) :
--   DROP INDEX IF EXISTS "Quote_leadId_idx", "Quote_clientId_idx", "Quote_projectId_idx",
--     "Document_projectId_idx", "Document_folderId_idx", "Document_clientId_idx", "Document_leadId_idx",
--     "Todo_leadId_idx", "Todo_projectId_idx", "Todo_clientId_idx", "PurchaseOrder_organizationId_numero_key",
--     "JournalEntry_statut_date_idx", "Invoice_projectId_idx", "Bill_projectId_idx", "Expense_vendorId_idx",
--     "LeadMessage_providerId_key", "LeadMessage_leadId_createdAt_idx", "ScheduledJob_type_status_idx",
--     "AdresseRef_codePostal_numero_idx";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261216210000_meilleure_version_index';

-- CreateIndex
CREATE INDEX "Quote_leadId_idx" ON "Quote"("leadId");

-- CreateIndex
CREATE INDEX "Quote_clientId_idx" ON "Quote"("clientId");

-- CreateIndex
CREATE INDEX "Quote_projectId_idx" ON "Quote"("projectId");

-- CreateIndex
CREATE INDEX "Document_projectId_idx" ON "Document"("projectId");

-- CreateIndex
CREATE INDEX "Document_folderId_idx" ON "Document"("folderId");

-- CreateIndex
CREATE INDEX "Document_clientId_idx" ON "Document"("clientId");

-- CreateIndex
CREATE INDEX "Document_leadId_idx" ON "Document"("leadId");

-- CreateIndex
CREATE INDEX "Todo_leadId_idx" ON "Todo"("leadId");

-- CreateIndex
CREATE INDEX "Todo_projectId_idx" ON "Todo"("projectId");

-- CreateIndex
CREATE INDEX "Todo_clientId_idx" ON "Todo"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_organizationId_numero_key" ON "PurchaseOrder"("organizationId", "numero");

-- CreateIndex
CREATE INDEX "JournalEntry_statut_date_idx" ON "JournalEntry"("statut", "date");

-- CreateIndex
CREATE INDEX "Invoice_projectId_idx" ON "Invoice"("projectId");

-- CreateIndex
CREATE INDEX "Bill_projectId_idx" ON "Bill"("projectId");

-- CreateIndex
CREATE INDEX "Expense_vendorId_idx" ON "Expense"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "LeadMessage_providerId_key" ON "LeadMessage"("providerId");

-- CreateIndex
CREATE INDEX "LeadMessage_leadId_createdAt_idx" ON "LeadMessage"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "ScheduledJob_type_status_idx" ON "ScheduledJob"("type", "status");

-- CreateIndex
CREATE INDEX "AdresseRef_codePostal_numero_idx" ON "AdresseRef"("codePostal", "numero");

