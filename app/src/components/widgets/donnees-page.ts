import { catalogueCourant, chargerPlanche, type FicheWidget, type WidgetCharge } from "@/lib/widgets/charger";
import type { Ecran } from "@/lib/widgets/planche";
import type { WidgetPose } from "@/lib/widgets/types";

/** Widgets (vague 18) — données d'une page de planche (serveur) : planche chargée + galerie permise + noms d'icônes. */
export async function donneesPageWidgets(ecran: Ecran): Promise<{
  initial: { widgets: WidgetPose[]; charges: WidgetCharge[]; parDefaut: boolean };
  galerie: FicheWidget[];
  nomsIcones: string[];
}> {
  const [initial, galerie] = await Promise.all([chargerPlanche(ecran), catalogueCourant()]);
  const nomsIcones = [...galerie.map((f) => f.icone), ...initial.charges.map((c) => c.icone)];
  for (const c of initial.charges) if (c.donnees.genre === "actions") for (const b of c.donnees.boutons) if (b.icone) nomsIcones.push(b.icone);
  return { initial, galerie, nomsIcones };
}
