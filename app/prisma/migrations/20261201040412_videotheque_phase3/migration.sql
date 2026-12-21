-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "videosAuto" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "typeVideoForce" TEXT,
ADD COLUMN     "videosAuto" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "termineLe" TIMESTAMP(3),
ADD COLUMN     "typeVideoForce" TEXT;

-- Vidéothèque (phase 3 VID) : "termineLe" posé au PASSAGE à TERMINE, vidé si le projet repart, quel que soit le
-- chemin du code (fiche, liste, actions par lot, connecteur). Les projets déjà terminés gardent NULL : jamais de vidéo
-- « après les travaux » pour eux.
CREATE OR REPLACE FUNCTION public.project_termine_le() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'TERMINE' AND OLD."status" IS DISTINCT FROM 'TERMINE' THEN
    NEW."termineLe" := now();
  ELSIF NEW."status" IS DISTINCT FROM 'TERMINE' THEN
    NEW."termineLe" := NULL;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER project_termine_le BEFORE UPDATE OF "status" ON "Project"
  FOR EACH ROW EXECUTE FUNCTION public.project_termine_le();
