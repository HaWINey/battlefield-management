/**
 * Fabricants d'armoires (plan Milmonde, 2026-12-10) — types communs, indépendants du fabricant. Module PUR.
 *
 * Un fabricant branché = un catalogue (modules avec plages de dimensions, accessoires), une en-tête par défaut (page de
 * présentation) et une fonction de traduction configurateur → codes. Milmonde est le premier ; un autre fabricant
 * ajoute son dossier `lib/fabricants/<cle>/` (catalogue.json, traduire.ts, gabarit).
 */

/** Plage [min, max] en pouces ; null = voir la page du spec book. */
export type Plage = [number, number] | null;

export interface ModuleCatalogue {
  code: string;
  nom: string;
  categorie: string;
  largeur: Plage;
  hauteur: Plage;
  profondeur: Plage;
  pageSpecBook?: number | null;
  /** Ligne revue par l'admin contre le spec book. */
  valide?: boolean;
}

export interface AccessoireCatalogue {
  code: string;
  nom: string;
  famille: string;
  pageSpecBook?: number | null;
}

export type NiveauAvertissement = "bloquant" | "attention" | "info";

export interface Avertissement {
  niveau: NiveauAvertissement;
  /** Numéro de ligne de module (ou d'accessoire si `accessoire`) visé, si c'est le cas. */
  ligne?: number;
  accessoire?: boolean;
  message: string;
}

/** Une ligne de la LISTE DES MODULES du fabricant. */
export interface LigneModule {
  ligne: number;
  qte: number;
  code: string;
  largeur: number;
  hauteur: number;
  profondeur: number;
  /** Format du fabricant (ex. W36-18-24.75, B15, DB4-18). */
  codeComplet: string;
  /** G, D, G-D, H (porte relevante), B ; vide si aucune porte. */
  pentures: string;
  /** Côtés finis : G, D, H, B et combinaisons « G-D-B ». */
  cotesFinis: string;
  interieurFini: boolean;
  description: string;
  options: string[];
  /** Zone du configurateur : haut, bas, îlot. */
  zone: string;
  /** Module 3D d'origine (id ou chemin), pour les étiquettes des plans. */
  moduleSceneId?: string;
  mur?: string;
  position?: number;
  /** auto = règle ; surcharge = posée par l'admin ou Claude. */
  source: "auto" | "surcharge";
  /** Pentures déduites par la règle : à confirmer (erreur la plus fréquente selon le fabricant). */
  penturesAConfirmer: boolean;
  /** Géométrie du caisson (plans et élévations) : empreinte dans le plan (po), bas et haut, face avant. */
  geo?: GeoLigne;
}

export interface GeoLigne {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  z0: number;
  z1: number;
  face: "x+" | "x-" | "y+" | "y-";
}

/** Une ligne de la LISTE DES ACCESSOIRES du fabricant. */
export interface LigneAccessoire {
  ligne: number;
  qte: number;
  code: string;
  /** Chant (« edge ») : 1L, 2L, 1C, 2C, 2S-2L ; vide si sans objet. */
  edge: string;
  /** Côtés finis : 1 ou 2 ; null si sans objet. */
  cotesFinis: 1 | 2 | null;
  description: string;
  /** Dimensions L × H × P (po), si connues. */
  dimensions?: { longueur?: number; hauteur?: number; profondeur?: number };
  /** Filler posé dans la 3D : sa place (élévations). */
  geo?: GeoLigne;
  mur?: string;
}

/** Valeurs de la page de présentation (cases et champs). */
export interface EnteteFabricant {
  materiel?: string;
  essence?: string;
  couleur?: string;
  lustre?: string;
  grain?: string;
  styleHaut?: string;
  styleBas?: string;
  styleIlot?: string;
  facadeTiroir?: string;
  construction?: string;
  coulisses?: string;
  pentures?: string;
  glacis?: string;
  vieillot?: string;
  verriere?: string;
  electros: boolean;
  /** Électros à prendre en compte (nom, largeur) ; leurs fiches suivent en pièces jointes. */
  listeElectros: string[];
  notes?: string;
}

export interface TraductionFabricant {
  entete: EnteteFabricant;
  lignes: LigneModule[];
  accessoires: LigneAccessoire[];
  avertissements: Avertissement[];
}

/** Arrondi au 1/16 po, écrit en décimal comme les fabricants (29.25, 14.625). */
export function seiziemes(n: number): number {
  return Math.round(n * 16) / 16;
}

export function dec(n: number): string {
  const v = seiziemes(n);
  return Number.isInteger(v) ? String(v) : String(v);
}

/** La valeur est-elle dans la plage (tolérance 1/32 po) ? Plage inconnue = oui. */
export function dansPlage(v: number, p: Plage): boolean {
  if (!p) return true;
  return v >= p[0] - 1 / 32 && v <= p[1] + 1 / 32;
}
