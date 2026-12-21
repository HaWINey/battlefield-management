/**
 * Armoires PAR ZONE (B2 du plan « options du configurateur ») : haut, bas, îlot. Module PUR.
 *
 *  - Couleur : rôles armoiresHaut, armoiresBas et armoiresIlot. Sans fini « armoiresIlot » dans la scène, l'îlot (et la
 *    péninsule) garde la couleur des bas, comme avant.
 *  - Style des portes : styleArmoiresHaut / styleArmoiresBas / styleArmoiresIlot ; absent = le style commun
 *    (styleArmoires), puis « shaker ». Les choix déjà enregistrés (styleArmoires seul) donnent donc le même rendu.
 *  - Zone d'une boîte : îlot (module ilot ou peninsule), haut (armoire du haut, colonne), sinon bas (caisson, lave-vaisselle).
 */

import { construireBoites, type Boite } from "../build";
import type { Choix, ConfigScene, RoleFini } from "./schema";
import { STYLE_ARMOIRES_DEFAUT, STYLES_ARMOIRES, type CleStyle } from "./styles";

export type ZoneArmoires = "haut" | "bas" | "ilot";

export const ZONES_ARMOIRES: readonly { zone: ZoneArmoires; titre: string; role: RoleFini; style: CleStyle }[] = [
  { zone: "haut", titre: "Haut", role: "armoiresHaut", style: "styleArmoiresHaut" },
  { zone: "bas", titre: "Bas", role: "armoiresBas", style: "styleArmoiresBas" },
  { zone: "ilot", titre: "Îlot", role: "armoiresIlot", style: "styleArmoiresIlot" },
];

/** Style des portes au pluriel, pour les textes (« Îlot : Vert forêt, portes plates »). */
export const PORTES_AU_PLURIEL: Record<string, string> = {
  shaker: "portes shaker", shakerMince: "portes shaker minces", plat: "portes plates", rainure: "portes cannelées", traditionnel: "portes traditionnelles",
};

/** Clés des styles de portes par zone. */
export const STYLES_PAR_ZONE: readonly CleStyle[] = ZONES_ARMOIRES.map((z) => z.style);

/** Zone d'une boîte d'armoire (null : pas une armoire). */
export function zoneArmoiresDe(b: Pick<Boite, "k" | "ilot">): ZoneArmoires | null {
  if (b.k !== "caisson" && b.k !== "haut" && b.k !== "colonne" && b.k !== "lv") return null;
  if (b.ilot) return "ilot";
  return b.k === "haut" || b.k === "colonne" ? "haut" : "bas";
}

/** Style des portes d'une zone : le style de la zone, sinon le style commun, sinon shaker. */
export function styleArmoiresDe(choix: Pick<Choix, "styles"> | null | undefined, zone: ZoneArmoires | null): string {
  const st = choix?.styles;
  const z = zone ? ZONES_ARMOIRES.find((x) => x.zone === zone)?.style : undefined;
  const v = (z && st?.[z]) || st?.styleArmoires;
  return v && STYLES_ARMOIRES.some((x) => x.cle === v) ? v : STYLE_ARMOIRES_DEFAUT;
}

/** Rôle qui donne la couleur d'une zone (l'îlot suit le bas sans fini « armoiresIlot »). */
export function roleCouleurZone(scene: Pick<ConfigScene, "finis">, zone: ZoneArmoires): RoleFini {
  if (zone === "ilot") return scene.finis.armoiresIlot ? "armoiresIlot" : "armoiresBas";
  return zone === "haut" ? "armoiresHaut" : "armoiresBas";
}

/** La scène règle ses armoires zone par zone (fini de l'îlot ou style de portes par zone) : affichage groupé. */
export function armoiresParZone(scene: Pick<ConfigScene, "finis" | "styles">): boolean {
  return !!scene.finis.armoiresIlot || STYLES_PAR_ZONE.some((k) => !!scene.styles?.[k]);
}

/** Zones d'armoires présentes dans la scène (avec ces choix), dans l'ordre haut, bas, îlot. */
export function zonesArmoiresPresentes(scene: ConfigScene, choix?: Partial<Choix> | null): ZoneArmoires[] {
  let boites: Boite[] = [];
  try { boites = construireBoites(scene, choix); } catch { return []; }
  const vues = new Set<ZoneArmoires>();
  for (const b of boites) { const z = zoneArmoiresDe(b); if (z && !b.sansPortes) vues.add(z); }
  // îlot sans portes (panneaux seulement) : il garde quand même sa couleur
  if (boites.some((b) => b.ilot)) vues.add("ilot");
  return ZONES_ARMOIRES.map((z) => z.zone).filter((z) => vues.has(z));
}
