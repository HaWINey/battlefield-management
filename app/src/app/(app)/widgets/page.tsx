import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Planche } from "@/components/widgets/planche";
import { donneesPageWidgets } from "@/components/widgets/donnees-page";
import { iconesPour } from "@/components/widgets/icones";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mes widgets" };

/**
 * Widgets du bureau (vague 18) : planche personnelle (écran « bureau »), 4 colonnes. Chacun ne voit que ce que son rôle
 * et le forfait permettent (revérifié par widget). Pont MCP : widgets.planche, widgets.catalogue, widgets.lire.
 */
export default async function WidgetsPage() {
  await requireRole("ADMIN", "OFFICE", "CHARGE_PROJET", "COMPTABLE");
  const { initial, galerie, nomsIcones } = await donneesPageWidgets("bureau");
  return (
    <div className="space-y-6">
      <PageHeader title="Mes widgets" eyebrow="Ma planche" description="Ta journée en un coup d'œil. Touche « Modifier » pour ajouter, retirer, réordonner ou régler tes widgets." />
      <Planche ecran="bureau" initial={initial} galerie={galerie} icones={iconesPour(nomsIcones)} />
    </div>
  );
}
