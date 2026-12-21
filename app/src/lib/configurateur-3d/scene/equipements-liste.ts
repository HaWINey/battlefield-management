/**
 * Listes des options d'évier, de robinet, d'électroménagers et du fini du carreau (styles du registre scene/styles.ts).
 * Données PURES, sans import : lues par le registre, la logique (scene/equipements.ts), le build et le rendu.
 */

/** Type d'évier. « simple » = cuve unique (comme le rendu d'avant, en vraie cuve quand les options sont offertes). */
export const TYPES_EVIER = [
  { cle: "simple", nom: "Simple" },
  { cle: "double", nom: "Double" },
  { cle: "tablier", nom: "À tablier (façade apparente)" },
] as const;
export type TypeEvier = (typeof TYPES_EVIER)[number]["cle"];

/** Pose de l'évier dans le comptoir (sans objet pour un évier à tablier). */
export const POSES_EVIER = [
  { cle: "sousComptoir", nom: "Sous le comptoir" },
  { cle: "rebord", nom: "À rebord" },
] as const;

/** Couleur (matériau) de l'évier. `materiau` : matériau fixe du moteur. */
export const COULEURS_EVIER = [
  { cle: "inox", nom: "Inox", materiau: "inox" },
  { cle: "granitNoir", nom: "Granit noir", materiau: "granitNoir" },
  { cle: "blanc", nom: "Blanc", materiau: "blanc" },
] as const;

/** Style du robinet. « colDeCygne » = le robinet d'origine (col de cygne). */
export const STYLES_ROBINET = [
  { cle: "colDeCygne", nom: "Col de cygne à douchette" },
  { cle: "pont", nom: "Pont à deux poignées" },
  { cle: "minimaliste", nom: "Minimaliste" },
  { cle: "commercial", nom: "Commercial à ressort" },
] as const;
export type StyleRobinet = (typeof STYLES_ROBINET)[number]["cle"];
/** Hauteur d'un robinet au-dessus du comptoir (po) : règle du dégagement sous une armoire du haut. */
export const HAUTEUR_ROBINET: Record<StyleRobinet, number> = { colDeCygne: 15.5, pont: 13, minimaliste: 14, commercial: 24 };

/** Fini du robinet : « poignees » = le fini des poignées (comme avant) ; sinon un métal fixe (`materiau`). */
export const FINIS_ROBINET = [
  { cle: "poignees", nom: "Comme les poignées", materiau: "poignees" },
  { cle: "chrome", nom: "Chrome", materiau: "metalChrome" },
  { cle: "inox", nom: "Inox brossé", materiau: "inox" },
  { cle: "noir", nom: "Noir mat", materiau: "noirMat" },
  { cle: "laiton", nom: "Laiton brossé", materiau: "metalLaiton" },
  { cle: "bronze", nom: "Bronze", materiau: "metalBronze" },
] as const;

/** Fini des électroménagers. « panneauIntegre » : frigo et lave-vaisselle habillés comme les armoires. */
export const FINIS_ELECTROS = [
  { cle: "inox", nom: "Inox" },
  { cle: "noir", nom: "Noir mat" },
  { cle: "blanc", nom: "Blanc" },
  { cle: "panneauIntegre", nom: "Panneau intégré (comme les armoires)" },
] as const;
export type FiniElectros = (typeof FINIS_ELECTROS)[number]["cle"];

/** Frigo encastré : au fini des électros, ou intégré (panneaux d'armoire, poignées au fini des poignées). */
export const FRIGO_INTEGRE = [
  { cle: "non", nom: "Au fini des électroménagers" },
  { cle: "oui", nom: "Intégré (panneaux comme les armoires)" },
] as const;
/** Lave-vaisselle : façade d'appareil au fini des électros, ou habillé comme les armoires. */
export const LAVE_VAISSELLE_INTEGRE = [
  { cle: "non", nom: "Façade d'appareil (fini des électroménagers)" },
  { cle: "oui", nom: "Intégré (habillé comme les armoires)" },
] as const;

/** Fini (reflet) du carreau du dosseret ou du plancher. « origine » = celui du carreau choisi. */
export const FINIS_CARREAU = [
  { cle: "origine", nom: "Selon le carreau choisi" },
  { cle: "lustre", nom: "Lustré" },
  { cle: "satine", nom: "Satiné" },
  { cle: "mat", nom: "Mat" },
  { cle: "zellige", nom: "Zellige ondulé" },
] as const;
export type FiniCarreau = (typeof FINIS_CARREAU)[number]["cle"];
/** Rugosité de base de la glaçure selon le fini (rendu réaliste). */
export const RUGOSITE_FINI_CARREAU: Record<Exclude<FiniCarreau, "origine">, number> = { lustre: 0.05, satine: 0.3, mat: 0.62, zellige: 0.09 };
