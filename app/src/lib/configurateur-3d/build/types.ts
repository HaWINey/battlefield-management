/**
 * Boîte : la primitive que le moteur 3D dessine. Tout module (armoire, frigo, escalier…) et toute la coquille
 * (murs, ouvertures, planchers) se résolvent en boîtes. Module PUR.
 */

import type { Face, Materiau, Point } from "../scene/schema";
import type { CoinResolu } from "../scene/coins";

export type GenreBoite =
  | "caisson"      // armoire du bas (tiroir + porte si h ≤ 36)
  | "haut"         // armoire du haut
  | "colonne"      // armoire pleine hauteur
  | "lv"           // lave-vaisselle : un seul panneau
  | "comptoir"
  | "electro"
  | "mur"
  | "fenetre"
  | "porte"
  | "tablette"
  | "boite"
  | "dalle";

export interface Boite {
  k: GenreBoite;
  /** Coin minimal (plan, po). Pour une boîte tournée : coin de la boîte AVANT rotation autour de son centre. */
  x: number;
  y: number;
  /** Bas de la boîte (hauteur depuis le plancher). */
  z: number;
  /** Dimensions : w le long de x, d le long de y, h en hauteur. */
  w: number;
  d: number;
  h: number;
  m: Materiau;
  /** Zone du configurateur (sélection, surbrillance). */
  zone?: string;
  /** Module source (id), pour la validation et les notes. */
  module?: string;
  /** Face avant des portes (armoires). */
  face?: Face;
  vitree?: boolean;
  sansPortes?: boolean;
  /** Nombre de portes imposé. */
  portes?: number;
  /** Tiroir en haut d'un caisson bas (défaut : vrai si h ≤ 36). */
  tiroir?: boolean;
  /**
   * Colonne : niches d'électros (micro-ondes, four) à hauteur réelle ; les façades se découpent autour (rendu/ouvrants.ts
   * rangeesFacade).
   */
  niches?: { z0: number; z1: number; genre: "microOndes" | "four" }[];
  /** Colonne : bas et dessus des armoires du haut voisines (même mur), pour aligner la découpe haut / bas des portes. */
  alignementHaut?: [number, number];
  /** Bande de débord d'un comptoir devant les portes (build/comptoirs.ts) : surface comptée, longueur non. */
  debordComptoir?: boolean;
  /** Banc de tiroirs : toute la façade de chaque colonne en N tiroirs (2 à 5), du plus bas (le plus haut) au plus mince. */
  tiroirs?: number;
  /** Rotation autour de l'axe vertical (radians, sens three.js). */
  rot?: number;
  estMur?: boolean;
  /** Marche d'un escalier qui monte (cachée quand les murs sont coupés). */
  marcheMonte?: boolean;
  /** Permis sous le plancher (escalier qui descend, cage). */
  sousPlancher?: boolean;
  /** Dalle : polygone du plan. */
  polygone?: Point[];
  /** Mesure à confirmer (pointillé dans l'éditeur). */
  aConfirmer?: boolean;
  /** Clé de peinture qui remplace le fini du rôle (couleur propre à un mur). */
  peinture?: string;
  /** Mur : normale vers la pièce (plan) et face de la boîte qui la regarde (0 +x, 1 −x, 4 +z, 5 −z de three.js). */
  normale?: Point;
  faceInterieure?: number;
  /** Module posé contre ce mur (id du mur) : le dosseret s'efface avec lui en mode « auto ». */
  surMur?: string;
  /** Abat-jour d'un luminaire (allumé le soir). */
  lampe?: boolean;
  /** Armoire du bas sous un évier : jamais de tiroir (plomberie), portes seulement (build/index.ts). */
  sousEvier?: boolean;
  /** Corps d'une hotte encastrée ou d'un micro-ondes à hotte intégrée (validation de la cuisson). */
  hotte?: boolean;
  /** Pièce d'un îlot ou d'une péninsule (couleur armoiresIlot si la scène l'a, style des portes de l'îlot). */
  ilot?: boolean;
  /**
   * Électroménager qui s'ouvre (F4), sur la boîte du corps : genre, face avant, et selon le genre le haut du
   * congélateur (frigo) ou la porte du four (bas, haut, marge de côté, retrait de la face du panneau).
   */
  electro?: ElectroOuvrant;
  /** Pièce rapportée d'un électroménager qui bouge avec une porte (« porte » : celle qui la couvre ; « tiroir »). */
  pieceElectro?: "porte" | "tiroir";
  /** Armoire de coin (scene/coins.ts) : portée par la première jambe ; le moteur de coin la dessine au complet. */
  coin?: CoinResolu;
  /** Jambe d'une armoire de coin : pas dessinée par le moteur ordinaire (corps, portes) ; compte pour la validation. */
  coinPart?: boolean;
  /** Aménagements intérieurs de cette armoire (scene/amenagements.ts ; posés par le build sur la caisse principale du module). */
  amenagements?: string[];
  /** Charnière imposée d'une armoire à une seule porte (« a » = début de la face, « b » = fin). */
  charniere?: "a" | "b";
  /**
   * Forme dessinée dans la boîte (salle de bain : miroir rond, vasque, cuvette, bain autoportant) : cylindre inscrit,
   * d'axe x ou y du plan, ou z (vertical) ; absente = la boîte elle-même.
   */
  forme?: "cylindre";
  /** Posé au mur (miroir, luminaire, accessoires) : s'efface avec son mur en mode « auto », comme le dosseret. */
  auMur?: boolean;
  axe?: "x" | "y" | "z";
  /** Morceau de dosseret caché sous le cadrage d'une ouverture : compté au métré, pas dessiné par le moteur. */
  sousCadrage?: boolean;
  /** Moulure de la coquille (plinthe, cadrage, rebord de fenêtre) : remplacée ou recolorée selon les styles de moulures. */
  moulure?: "plinthe" | "cadrage" | "rebord";
  /** Bloc du robinet (simple) : remplacé par le modèle du robinet dans le réaliste. */
  robinet?: boolean;
  /** Armoire d'évier dont la caisse est abaissée sous la cuve (build/evier.ts) : sa hauteur réelle (métré, ébéniste). */
  hauteurCaisse?: number;
  /**
   * Armoire d'un évier encastré (pas un évier tablier) : les portes montent jusqu'à 1,5 po sous le comptoir (une mince
   * traverse fixe au-dessus), devant la caisse abaissée sous la cuve ; jamais de fausse façade qui ressemble à un tiroir.
   */
  portesHautes?: boolean;
  /** Lave-vaisselle au fini d'électroménager (inox, noir, blanc) : façade plate d'appareil, longue barre. */
  facadeElectro?: boolean;
  /**
   * Gadget de cuisine (scene/gadgets.ts) : la boîte est son emprise (métré, validation) ; le moteur le dessine au
   * complet par rendu/gadgets3d.ts (modèle, ce qui s'ouvre ou se lève).
   */
  gadget?: GadgetBoite;
}

export type GenreGadget =
  | "potFiller" | "prise" | "recharge" | "garage" | "tiroirElectro" | "refroidisseur" | "stationCafe"
  | "robinetCapteur" | "robinetAppoint" | "savon" | "broyeur" | "evierAtelier" | "barrePrises";

/** Gadget dessiné dans le repère local de son module (s le long, t vers la pièce, z en hauteur ; pouces). */
export interface GadgetBoite {
  genre: GenreGadget;
  /** Identifiant stable (ouvrants : « <id>:g »). */
  id: string;
  /** Repère du module : origine (arrière, début), u le long, n vers l'avant (plan). */
  o: Point;
  u: Point;
  n: Point;
  s0: number; s1: number; t0: number; t1: number; z0: number; z1: number;
  /** vin | boissons, microOndes | rechaud, relevante | rideau, eauFiltree | eauBouillante. */
  variante?: string;
  /** Tiroir de recharge : identifiant du tiroir qui le porte (« <module>#0:t0 »). */
  tiroir?: string;
  /** Broyeur : centre (s, t) de la bonde sous laquelle se pose l'appareil. */
  drain?: [number, number];
}

export type ElectroOuvrant =
  | { genre: "frigo"; face: Face; zt: number }
  | { genre: "four"; face: Face; z0: number; z1: number; marge: number; retrait: number };

/** Erreur de construction lisible (renvoyée telle quelle à Claude ou à l'éditeur). */
export class ErreurScene extends Error {
  constructor(message: string, readonly chemin?: string) {
    super(message);
    this.name = "ErreurScene";
  }
}
