/**
 * Listes des options de luminaires, tabourets et chaises (styles du registre scene/styles.ts). Données PURES, sans
 * import : lues par le registre, la logique (scene/mobilier.ts) et le rendu (rendu/mobilier3d.ts).
 */

/** Style des suspensions au-dessus de l'îlot ou de la table. « globe » = modèle d'origine (globe opalin). */
export const STYLES_LUMINAIRES = [
  { cle: "globe", nom: "Globe en verre opalin" },
  { cle: "cloche", nom: "Cloche en métal" },
  { cle: "cage", nom: "Cage en fil de métal" },
  { cle: "lineaire", nom: "Linéaire (une longue barre)" },
  { cle: "lanterne", nom: "Lanterne" },
  { cle: "dome", nom: "Dôme en rotin" },
] as const;
export type StyleLuminaire = (typeof STYLES_LUMINAIRES)[number]["cle"];

/** Fini du métal des luminaires (sans effet sur le globe d'origine). Valeurs de rendu : rendu/mobilier3d.ts. */
export const FINIS_METAL = [
  { cle: "noir", nom: "Noir mat" },
  { cle: "laiton", nom: "Laiton" },
  { cle: "chrome", nom: "Chrome" },
  { cle: "blanc", nom: "Blanc" },
] as const;

/** Nombre de suspensions : « origine » = celles du plan ; sinon réparties sur la longueur de l'îlot ou de la table. */
export const NOMBRES_LUMINAIRES = [
  { cle: "origine", nom: "Comme proposé" },
  { cle: "1", nom: "1" },
  { cle: "2", nom: "2" },
  { cle: "3", nom: "3" },
] as const;

export const ENCASTRES = [
  { cle: "non", nom: "Non" },
  { cle: "oui", nom: "Oui" },
] as const;

/** Tabourets : « classique » = modèle d'origine (tabouret de métal). */
export const STYLES_TABOURETS = [
  { cle: "classique", nom: "Métal classique" },
  { cle: "bois", nom: "Bois, dossier bas" },
  { cle: "industriel", nom: "Métal industriel" },
  { cle: "rembourre", nom: "Rembourré (tissu)" },
  { cle: "rotin", nom: "Rotin" },
  { cle: "bloc", nom: "Bloc plein" },
] as const;

/** Chaises de la table : « classique » = modèle d'origine (chaise de bois peint). */
export const STYLES_CHAISES = [
  { cle: "classique", nom: "Bois peint" },
  { cle: "bois", nom: "Bois naturel à barreaux" },
  { cle: "industriel", nom: "Métal industriel" },
  { cle: "rembourre", nom: "Rembourrée (tissu)" },
  { cle: "rotin", nom: "Rotin" },
] as const;

/** Couleur des tabourets et chaises : bois, tissu ou rotin selon le style (sans effet sur les modèles d'origine). */
export const FINIS_ASSISES = [
  { cle: "naturel", nom: "Chêne naturel" },
  { cle: "noyer", nom: "Noyer" },
  { cle: "noir", nom: "Noir" },
  { cle: "blanc", nom: "Blanc" },
  { cle: "gris", nom: "Gris pâle" },
  { cle: "cognac", nom: "Cognac" },
] as const;

/** Nombre de tabourets : « origine » = ceux du plan ; « auto » = un par 24 po du côté repas. */
export const NOMBRES_TABOURETS = [
  { cle: "origine", nom: "Comme proposé" },
  { cle: "auto", nom: "Selon la longueur" },
  { cle: "2", nom: "2" },
  { cle: "3", nom: "3" },
  { cle: "4", nom: "4" },
  { cle: "5", nom: "5" },
] as const;
