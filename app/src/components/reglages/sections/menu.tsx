// Pages du menu : chaque utilisateur choisit les entrées affichées dans SA barre latérale (et la barre du bas mobile).
import { requireUser } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { liensMasques } from "@/lib/acces/menu";
import { pagesChoisissables } from "@/lib/nav";
import { pagesMasqueesDe } from "@/lib/menu-personnel";
import { ChoixPagesMenu } from "@/components/reglages/choix-pages-menu";

export default async function SectionMenu() {
  const user = await requireUser();
  const [masquesOrg, cachees] = await Promise.all([getOrgId().then(liensMasques), pagesMasqueesDe(user.id)]);
  return (
    <div className="max-w-2xl">
      <ChoixPagesMenu pages={pagesChoisissables(user.role, masquesOrg)} cachees={cachees} />
    </div>
  );
}
