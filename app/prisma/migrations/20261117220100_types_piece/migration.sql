-- AlterEnum : nouveaux types de pièce (ajouts seulement ; PostgreSQL 16 accepte plusieurs ADD VALUE dans une migration).
ALTER TYPE "TypePiece" ADD VALUE 'SOUS_SOL';
ALTER TYPE "TypePiece" ADD VALUE 'CHAMBRE';
ALTER TYPE "TypePiece" ADD VALUE 'SALON';
ALTER TYPE "TypePiece" ADD VALUE 'SALLE_A_MANGER';
ALTER TYPE "TypePiece" ADD VALUE 'CORRIDOR_ENTREE';
ALTER TYPE "TypePiece" ADD VALUE 'SALLE_DE_LAVAGE';
ALTER TYPE "TypePiece" ADD VALUE 'BUREAU';
ALTER TYPE "TypePiece" ADD VALUE 'GARAGE';
ALTER TYPE "TypePiece" ADD VALUE 'AUTRE';
