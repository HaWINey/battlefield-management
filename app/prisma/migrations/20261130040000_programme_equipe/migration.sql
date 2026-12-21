-- Programme de chantier aux employés et sous-traitants : cellulaire de l'employé, texto automatique la veille. ADDITIVE.
-- Retour : (notes internes)
-- AlterTable
ALTER TABLE "OrganizationSettings" ADD COLUMN     "programmeEmployesAuto" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Resource" ADD COLUMN     "telephone" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "chatCanalId" TEXT;
