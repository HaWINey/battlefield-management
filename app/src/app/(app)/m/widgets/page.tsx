import { requireUser } from "@/lib/session";
import { Planche } from "@/components/widgets/planche";
import { donneesPageWidgets } from "@/components/widgets/donnees-page";
import { iconesPour } from "@/components/widgets/icones";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mes widgets" };

/**
 * Widgets du téléphone (vague 18) : planche personnelle de l'employé (écran « telephone »), 2 colonnes, gros doigts.
 * Un employé du terrain ne voit que SES heures, SES tâches, SES chantiers ; jamais d'argent (revérifié par widget).
 */
export default async function MesWidgetsTelephone() {
  await requireUser();
  const { initial, galerie, nomsIcones } = await donneesPageWidgets("telephone");
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <h1 className="text-xl font-semibold">Mes widgets</h1>
      <Planche ecran="telephone" initial={initial} galerie={galerie} icones={iconesPour(nomsIcones)} />
    </div>
  );
}
