import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { lireListeFile } from "@/lib/tableau-bord/file";
import { fileDuJour } from "./donnees";
import { FileClient } from "./file-client";

export const dynamic = "force-dynamic";

const TITRES = { urgent: "Urgent", aContacter: "À appeler", tout: "Urgent et à appeler" } as const;

/**
 * L4-07 — « File du jour » : les leads du Bilan (onglets Urgent / À appeler), un à la fois. Appeler → Résultat de l'appel
 * (actions existantes : leads.resultatAppel, changement d'étape, RDV) → suivant, sans revenir à la liste.
 * Mêmes rôles que le Bilan du tableau de bord (bureau). Ouverte par le bouton « Commencer la file » du Bilan (pas de menu).
 */
export default async function FilePage({ searchParams }: { searchParams: { liste?: string; vue?: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const liste = lireListeFile(searchParams.liste);
  const vue = searchParams.vue === "tout" ? "tout" : "moi";
  const file = await fileDuJour({ userId: user.id, vue, liste });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="File du jour" description={`${TITRES[liste]} · ${vue === "tout" ? "toute l'équipe" : "mes fiches et les non assignées"}`} />
      <FileClient cartes={file.cartes} />
    </div>
  );
}
