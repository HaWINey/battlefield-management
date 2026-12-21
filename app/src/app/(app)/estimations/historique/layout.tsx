import { GardeFonction } from "@/components/acces/garde-fonction";
import { etatFonction } from "@/lib/acces/garde";
import { getOrgId } from "@/lib/organisation/contexte";
import { aDesDonneesHistorique } from "@/lib/historique/revision-donnees";

/**
 * Import de l'historique : section gardée par la fonction « import_historique » (lib/acces/fonctions.ts).
 * Fonction retirée (lectureSeuleSiDesactive, décision 4) : lecture seule SI l'entreprise a des données ; une entreprise
 * qui ne l'a jamais achetée voit « Fonction non incluse dans votre accès ».
 */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const orgId = await getOrgId();
  if ((await etatFonction("import_historique", orgId)) === "lecture" && !(await aDesDonneesHistorique(orgId))) {
    return <GardeFonction cle="import_historique" sansLecture>{children}</GardeFonction>;
  }
  return <GardeFonction cle="import_historique">{children}</GardeFonction>;
}
