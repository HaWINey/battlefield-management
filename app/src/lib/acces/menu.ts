import { navItems } from "@/lib/nav";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { espacePostizConfigure } from "@/lib/postiz/espace";
import { droitsDe } from "./droits";
import { FEATURES, SANS_LECTURE, fonctionDePage, type DefinitionFonction } from "./fonctions";

/** Pages qui ouvrent le Postiz de l'entreprise : masquées tant qu'elle n'a pas SON espace (lot I2). */
export const PAGES_POSTIZ: readonly string[] = ["/publier"];

/**
 * Module 13 R6 : liens du menu à masquer pour l'organisation — fonction non incluse et sans lecture seule (R7 : une
 * fonction désactivée qui garde ses données lisibles reste au menu). Exemple (tout inclus) : liste vide, menu inchangé.
 * Lot I2 : une autre organisation ne voit /publier qu'avec la fonction ET son espace Postiz configuré (coffre).
 */
export async function liensMasques(orgId: string): Promise<string[]> {
  const d = await droitsDe(orgId);
  const masques = navItems
    .filter((i) => {
      const cle = fonctionDePage(i.href);
      return cle !== null && !d.features[cle] && (SANS_LECTURE.includes(cle) || !(FEATURES[cle] as DefinitionFonction).lectureSeuleSiDesactive);
    })
    .map((i) => i.href);
  if (orgId === ORG_OPERATEUR_ID) return masques;
  const aMasquer = navItems.filter((i) => PAGES_POSTIZ.includes(i.href) && !masques.includes(i.href));
  if (aMasquer.length && !(await espacePostizConfigure(orgId))) masques.push(...aMasquer.map((i) => i.href));
  return masques;
}
