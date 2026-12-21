/**
 * Listes des options de moulures (styles du registre scene/styles.ts) et dimensions de chaque profil. Données PURES,
 * sans import à l'exécution : lues par le registre, la construction des boîtes (build/index.ts), la logique
 * (scene/moulures.ts) et le rendu (rendu/moulures3d.ts).
 *
 * Défauts = rendu d'avant : pas de couronne, de cache-lumière, de corbeaux, de cantonnière, de panneaux de fin ni de
 * pilastres ; plinthes et cadrages « d'origine » (la plinthe plate de 4,5 po et le cadrage plat de 2,5 po de la
 * coquille, fini du rôle « moulures »).
 */

import type { Materiau } from "./schema";

/** M1. Moulure couronne sur les armoires du haut (et les colonnes). */
export const COURONNES = [
  { cle: "aucune", nom: "Aucune" },
  { cle: "simple", nom: "Simple" },
  { cle: "etagee", nom: "Étagée (2 pièces)" },
  { cle: "plafond", nom: "Jusqu'au plafond" },
] as const;
/** M2. Cache-lumière sous les armoires du haut. */
export const CACHES_LUMIERE = [
  { cle: "aucun", nom: "Aucun" },
  { cle: "plat", nom: "Plat" },
  { cle: "profile", nom: "Profilé (cache la DEL)" },
] as const;
/** M3. Plinthes du plancher. « origine » = plinthe plate de la coquille (4,5 po). */
export const PLINTHES = [
  { cle: "origine", nom: "Comme proposé" },
  { cle: "plate3", nom: "Plate 3 po" },
  { cle: "moderne4", nom: "Moderne 4 po" },
  { cle: "colonial5", nom: "Coloniale 5 po" },
  { cle: "carree6", nom: "Carrée 6 po" },
] as const;
/** M4. Cadrages des portes et des fenêtres. « origine » = cadrage plat de la coquille (2,5 po). */
export const CADRAGES = [
  { cle: "origine", nom: "Comme proposé" },
  { cle: "plats", nom: "Plats" },
  { cle: "biseautes", nom: "Biseautés" },
  { cle: "coloniaux", nom: "Coloniaux" },
  { cle: "sans", nom: "Sans cadrage (gypse retourné)" },
] as const;
/** M5. Corbeaux sous le porte-à-faux de l'îlot. */
export const CORBEAUX = [
  { cle: "aucun", nom: "Aucun" },
  { cle: "droits", nom: "Droits" },
  { cle: "volutes", nom: "À volutes" },
  { cle: "equerres", nom: "Équerres en métal noir" },
] as const;
/** M6. Cantonnière au-dessus de l'évier (sous la fenêtre, entre deux armoires du haut). */
export const CANTONNIERES = [
  { cle: "aucune", nom: "Aucune" },
  { cle: "droite", nom: "Droite" },
  { cle: "arquee", nom: "Arquée" },
] as const;
/** M7. Panneaux de fin aux bouts exposés des rangées d'armoires. */
export const PANNEAUX_FIN = [
  { cle: "aucun", nom: "Aucun" },
  { cle: "plat", nom: "Panneau plat" },
  { cle: "shaker", nom: "Panneau shaker" },
] as const;
/** M7. Pilastres aux bouts de l'îlot. */
export const PILASTRES = [
  { cle: "non", nom: "Non" },
  { cle: "oui", nom: "Oui, aux bouts de l'îlot" },
] as const;
/** Couleur des moulures d'armoires (couronne, cache-lumière, cantonnière, corbeaux, pilastres). */
export const COULEURS_MOULURES = [
  { cle: "armoires", nom: "Assortie aux armoires" },
  { cle: "murs", nom: "Assortie aux murs" },
  { cle: "blanc", nom: "Blanc" },
  { cle: "bois", nom: "Bois" },
] as const;
/** Couleur des plinthes et des cadrages. « origine » = le fini « Plinthes et cadrages » de la scène. */
export const COULEURS_PLINTHES = [
  { cle: "origine", nom: "Comme proposé" },
  { cle: "murs", nom: "Assortie aux murs" },
  { cle: "blanc", nom: "Blanc" },
  { cle: "bois", nom: "Bois" },
] as const;

// ------------------------------------------------------------------ dimensions (po)

/** Hauteur et épaisseur des plinthes (« origine » : celles de la coquille). */
export const DIM_PLINTHES: Record<string, { h: number; ep: number }> = {
  origine: { h: 4.5, ep: 0.6 }, plate3: { h: 3, ep: 0.5 }, moderne4: { h: 4, ep: 0.5 }, colonial5: { h: 5, ep: 0.6 }, carree6: { h: 6, ep: 0.75 },
};
/** Largeur des cadrages (« sans » : 0). */
export const LARGEUR_CADRAGE: Record<string, number> = { origine: 2.5, plats: 2.5, biseautes: 2.75, coloniaux: 3.25, sans: 0 };
/** Hauteur de la couronne (« plafond » : couronne posée au plafond au-dessus de la bande de remplissage). */
export const HAUTEUR_COURONNE: Record<string, number> = { simple: 3.5, etagee: 6, plafond: 3.5 };
/** « Jusqu'au plafond » : seulement si l'espace au-dessus des armoires du haut est sous cette hauteur (po). */
export const ESPACE_MAX_PLAFOND = 18;
/** Corbeaux : porte-à-faux minimal (po). */
export const PORTE_A_FAUX_MIN_CORBEAUX = 10;

/** Clés des styles de moulures (section « Moulures » du client). */
export const CLES_MOULURES = [
  "couronne", "cacheLumiere", "plinthes", "cadrages", "corbeaux", "cantonniere", "panneauxFin", "pilastres", "couleurMoulures", "couleurPlinthes",
] as const;
export type CleMoulure = (typeof CLES_MOULURES)[number];

/** Matériau d'une moulure selon sa couleur ; « armoires » = le rôle de la zone (haut, bas, îlot) passé par l'appelant. */
export function materiauCouleur(couleur: string | undefined, armoires: Materiau): Materiau {
  switch (couleur) {
    case "murs": return "murs";
    case "blanc": return "blanc";
    case "bois": return "bois";
    case "origine": return "moulures";
    default: return armoires;
  }
}

/**
 * Boîtes de la coquille selon les styles choisis (build/index.ts) : plinthes et cadrages d'origine retirés quand le
 * client en choisit d'autres (le rendu les dessine en profils : rendu/moulures3d.ts), ou recolorés. Rebords de fenêtre
 * gardés. Mêmes objets si rien ne change.
 */
export function ajusterBoitesMoulures<T extends { m: Materiau; moulure?: "plinthe" | "cadrage" | "rebord" }>(
  styles: Partial<Record<string, string>> | undefined, offerts: Partial<Record<string, unknown>> | undefined, boites: T[],
): T[] {
  const v = (k: CleMoulure) => (offerts?.[k] ? styles?.[k] : undefined);
  const plinthes = v("plinthes"), cadrages = v("cadrages"), couleur = v("couleurPlinthes");
  const retirerP = !!plinthes && plinthes !== "origine", retirerC = !!cadrages && cadrages !== "origine";
  const mat = couleur && couleur !== "origine" ? materiauCouleur(couleur, "moulures") : null;
  if (!retirerP && !retirerC && !mat) return boites;
  const out: T[] = [];
  for (const b of boites) {
    if (b.moulure === "plinthe" && retirerP) continue;
    if (b.moulure === "cadrage" && retirerC) continue;
    out.push(mat && b.moulure ? { ...b, m: mat } : b);
  }
  return out;
}

/** Moulures offertes d'office par les gabarits intégrés et les coquilles (défauts = rendu d'avant). */
export const MOULURES_OFFERTES_DEFAUT = {
  couronne: { defaut: "aucune" }, cacheLumiere: { defaut: "aucun" }, plinthes: { defaut: "origine" }, cadrages: { defaut: "origine" },
  corbeaux: { defaut: "aucun" }, cantonniere: { defaut: "aucune" }, panneauxFin: { defaut: "aucun" }, pilastres: { defaut: "non" },
  couleurMoulures: { defaut: "armoires" }, couleurPlinthes: { defaut: "origine" },
} as const;
