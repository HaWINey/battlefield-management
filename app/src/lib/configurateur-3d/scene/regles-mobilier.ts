/**
 * Règles du mobilier (luminaires, tabourets), ajoutées au registre unique de scene/regles.ts. Module PUR.
 *  - faisabilité : un nombre de tabourets qui n'entre pas le long du côté repas (22 po par place) est grisé ;
 *    même chose pour les suspensions (20 po par suspension, 3 au plus). « Comme proposé » et « Selon la longueur »
 *    restent permis.
 */

import type { ContexteRegles, Interdit, Regle } from "./regles";
import { placesMobilier } from "./mobilier";
import { NOMBRES_LUMINAIRES, NOMBRES_TABOURETS } from "./mobilier-liste";

type InterditBrut = Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string };
const offert = (c: ContexteRegles, k: string) => !!(c.scene.styles as Record<string, unknown> | undefined)?.[k];

const cache = new WeakMap<ContexteRegles, ReturnType<typeof placesMobilier>>();
function places(c: ContexteRegles) {
  let p = cache.get(c);
  if (!p) { p = placesMobilier(c.actifs.map((a) => a.module)); cache.set(c, p); }
  return p;
}

export const REGLES_MOBILIER: readonly Regle[] = [
  {
    id: "places-tabourets",
    phraseClient: "Le comptoir n'est pas assez long pour plus de tabourets.",
    genre: "faisabilite",
    titre: "Tabourets : place le long du comptoir",
    description: "Un tabouret demande au moins 22 po de comptoir du côté repas ; un nombre qui n'entre pas est grisé.",
    interdits: (c) => {
      const max = offert(c, "nombreTabourets") ? places(c).tabourets : null;
      if (max === null) return [];
      return NOMBRES_TABOURETS.filter((v) => Number(v.cle) > max).map((v): InterditBrut => ({
        cible: "style", cle: "nombreTabourets", valeur: v.cle,
        raison: `Il n'y a de la place que pour ${max} tabouret${max > 1 ? "s" : ""} (22 po par place le long du comptoir).`,
        client: `Il n'y a de la place que pour ${max} tabouret${max > 1 ? "s" : ""}.`,
      }));
    },
  },
  {
    id: "places-luminaires",
    phraseClient: "Le comptoir n'est pas assez long pour plus de luminaires.",
    genre: "faisabilite",
    titre: "Suspensions : place au-dessus du comptoir",
    description: "Une suspension demande environ 20 po de comptoir (ou de table) ; un nombre qui n'entre pas est grisé.",
    interdits: (c) => {
      const max = offert(c, "nombreLuminaires") ? places(c).luminaires : null;
      if (max === null) return [];
      return NOMBRES_LUMINAIRES.filter((v) => Number(v.cle) > max).map((v): InterditBrut => ({
        cible: "style", cle: "nombreLuminaires", valeur: v.cle,
        raison: `Il n'y a de la place que pour ${max} luminaire${max > 1 ? "s" : ""} (20 po par suspension).`,
        client: `Il n'y a de la place que pour ${max} luminaire${max > 1 ? "s" : ""}.`,
      }));
    },
  },
];
