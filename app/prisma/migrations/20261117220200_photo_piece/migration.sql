-- Photo d'ensemble d'une pièce (croquis de mesures) : lien facultatif Document → FichePiece. Ajout seulement.
ALTER TABLE "Document" ADD COLUMN "fichePieceId" TEXT;
CREATE INDEX "Document_fichePieceId_idx" ON "Document"("fichePieceId");
ALTER TABLE "Document" ADD CONSTRAINT "Document_fichePieceId_fkey" FOREIGN KEY ("fichePieceId") REFERENCES "FichePiece"("id") ON DELETE SET NULL ON UPDATE CASCADE;
