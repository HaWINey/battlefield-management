/**
 * Listes des options de la SALLE DE BAIN (C7) : douche, bain, vanité, miroir, luminaire de vanité, toilette,
 * accessoires, fini de la robinetterie. Données PURES, sans import : lues par le registre des styles
 * (scene/styles.ts), la construction (build/sdb.ts), les règles, le métré et le devis.
 *
 * Valeur par défaut du registre = ce que dessine un module sans choix (douche avec seuil, porte battante, drain
 * central, aucune niche ni banc, bain encastré, vanité simple, miroir rectangulaire, barre lumineuse, toilette au
 * plancher, barre à serviettes, chrome).
 */

/** Entrée de la douche. Sans seuil = de plain-pied, demande un drain linéaire (scene/regles.ts). */
export const ENTREES_DOUCHE = [
  { cle: "seuil", nom: "Avec seuil (bordure de 4 po)" },
  { cle: "sansSeuil", nom: "Sans seuil (de plain-pied)" },
] as const;

/** Porte de la douche (côté ouvert). */
export const PORTES_DOUCHE = [
  { cle: "battante", nom: "Porte battante et panneau fixe" },
  { cle: "coulissante", nom: "Portes coulissantes" },
  { cle: "vitreFixe", nom: "Vitre fixe, entrée ouverte" },
  { cle: "sansPorte", nom: "Sans vitre (walk-in)" },
] as const;

/** Drain et pente du plancher de douche. */
export const DRAINS_DOUCHE = [
  { cle: "central", nom: "Drain central (pente vers le centre)" },
  { cle: "lineaire", nom: "Drain linéaire au fond (une seule pente)" },
  { cle: "lineaireEntree", nom: "Drain linéaire à l'entrée (une seule pente)" },
] as const;
export const estDrainLineaire = (v: string | undefined) => v === "lineaire" || v === "lineaireEntree";

export const NICHES_DOUCHE = [
  { cle: "aucune", nom: "Aucune" },
  { cle: "une", nom: "Une niche" },
  { cle: "deux", nom: "Deux niches superposées" },
] as const;

/** Bas de la (première) niche, en po depuis le plancher. */
export const HAUTEURS_NICHE = [
  { cle: "36", nom: "Basse (36 po)" },
  { cle: "44", nom: "Standard (44 po)" },
  { cle: "52", nom: "Haute (52 po)" },
] as const;

export const CARRELAGES_NICHE = [
  { cle: "assorti", nom: "Comme les murs" },
  { cle: "contraste", nom: "Contrastée (comme le plancher de douche)" },
] as const;

export const BANCS_DOUCHE = [
  { cle: "aucun", nom: "Aucun" },
  { cle: "encastre", nom: "Banc encastré" },
  { cle: "flottant", nom: "Banc flottant" },
  { cle: "coin", nom: "Siège de coin" },
] as const;

/** Fini du carreau des murs de douche (reflet dans la lumière). */
export const FINIS_CARREAU_DOUCHE = [
  { cle: "lustre", nom: "Lustré", rugosite: 0.1 },
  { cle: "satine", nom: "Satiné", rugosite: 0.32 },
  { cle: "mat", nom: "Mat", rugosite: 0.62 },
  { cle: "texture", nom: "Texturé", rugosite: 0.8 },
] as const;

export const STYLES_BAIN = [
  { cle: "encastre", nom: "Bain encastré (en alcôve)" },
  { cle: "autoportant", nom: "Bain autoportant" },
] as const;

export const TYPES_VANITE = [
  { cle: "simple", nom: "Simple (une vasque)" },
  { cle: "double", nom: "Double (deux vasques)" },
] as const;

/** Largeur de la vanité (po) ; « origine » = celle du plan. */
export const LARGEURS_VANITE = [
  { cle: "origine", nom: "Selon le plan" },
  { cle: "24", nom: "24 po" },
  { cle: "30", nom: "30 po" },
  { cle: "36", nom: "36 po" },
  { cle: "48", nom: "48 po" },
  { cle: "60", nom: "60 po" },
  { cle: "72", nom: "72 po" },
] as const;
/** Vanité double : largeur minimale (po). */
export const LARGEUR_MIN_DOUBLE = 60;

export const VASQUES_VANITE = [
  { cle: "encastree", nom: "Sous le comptoir" },
  { cle: "posee", nom: "Vasque posée" },
  { cle: "integree", nom: "Intégrée au comptoir" },
] as const;

export const MIROIRS_VANITE = [
  { cle: "rectangulaire", nom: "Miroir rectangulaire" },
  { cle: "rond", nom: "Miroir rond" },
  { cle: "armoire", nom: "Armoire à pharmacie (miroir)" },
] as const;

export const LUMINAIRES_VANITE = [
  { cle: "barre", nom: "Barre lumineuse" },
  { cle: "appliques", nom: "Appliques de chaque côté" },
  { cle: "globes", nom: "Barre à globes" },
] as const;

export const TYPES_TOILETTE = [
  { cle: "standard", nom: "Au plancher" },
  { cle: "suspendue", nom: "Suspendue (réservoir dans le mur)" },
] as const;

export const ACCESSOIRES_SDB = [
  { cle: "aucun", nom: "Aucun" },
  { cle: "barre", nom: "Barre à serviettes" },
  { cle: "crochets", nom: "Crochets" },
  { cle: "barreCrochets", nom: "Barre et crochets" },
] as const;

/** Fini de la robinetterie et de la quincaillerie (douche, bain, vanité, accessoires, cadres). */
export const FINIS_ROBINETTERIE = [
  { cle: "chrome", nom: "Chrome", materiau: "metalChrome" },
  { cle: "noir", nom: "Noir mat", materiau: "metalNoir" },
  { cle: "nickel", nom: "Nickel brossé", materiau: "metalNickel" },
  { cle: "laiton", nom: "Laiton brossé", materiau: "metalLaiton" },
  { cle: "bronze", nom: "Bronze huilé", materiau: "metalBronze" },
] as const;
export type MateriauRobinetterie = (typeof FINIS_ROBINETTERIE)[number]["materiau"];
