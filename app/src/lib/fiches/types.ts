/**
 * Fiches de mesures (cuisines / salles de bain) — types partagés client/serveur.
 * Module PUR : aucune dépendance à Prisma, importable dans les composants client.
 * Les unions reprennent EXACTEMENT les enums du schéma Prisma.
 *
 * Tout est en MILLIMÈTRES ENTIERS. cm / po ne sont qu'un choix d'affichage.
 * Une valeur nulle va TOUJOURS avec l'état NON_MESUREE (on n'invente rien).
 */

export type TypePiece =
  | "CUISINE" | "SALLE_DE_BAIN" | "SOUS_SOL" | "CHAMBRE" | "SALON" | "SALLE_A_MANGER"
  | "CORRIDOR_ENTREE" | "SALLE_DE_LAVAGE" | "BUREAU" | "GARAGE" | "AUTRE"
  | "TERRASSE" | "TERRAIN" | "STATIONNEMENT" | "AMENAGEMENT_PAYSAGER";
/** Ordre d'affichage des types de pièce (choix au téléphone). */
export const TYPES_PIECE: readonly TypePiece[] = [
  "CUISINE", "SALLE_DE_BAIN", "SOUS_SOL", "CHAMBRE", "SALON", "SALLE_A_MANGER",
  "CORRIDOR_ENTREE", "SALLE_DE_LAVAGE", "BUREAU", "GARAGE", "AUTRE",
  "TERRASSE", "TERRAIN", "STATIONNEMENT", "AMENAGEMENT_PAYSAGER",
];
/** Plans EXTÉRIEURS (terrassement, pavage, aménagement) : le contour se relève comme les murs d'une pièce. */
export const TYPES_EXTERIEURS: ReadonlySet<string> = new Set(["TERRASSE", "TERRAIN", "STATIONNEMENT", "AMENAGEMENT_PAYSAGER"]);
export const estExterieur = (t: string): boolean => TYPES_EXTERIEURS.has(t);
export const LIBELLE_TYPE_PIECE: Record<TypePiece, string> = {
  CUISINE: "Cuisine", SALLE_DE_BAIN: "Salle de bain", SOUS_SOL: "Sous-sol", CHAMBRE: "Chambre", SALON: "Salon",
  SALLE_A_MANGER: "Salle à manger", CORRIDOR_ENTREE: "Corridor / entrée", SALLE_DE_LAVAGE: "Salle de lavage",
  BUREAU: "Bureau", GARAGE: "Garage", AUTRE: "Autre",
  TERRASSE: "Terrasse / patio", TERRAIN: "Terrain / cour", STATIONNEMENT: "Entrée / stationnement", AMENAGEMENT_PAYSAGER: "Aménagement paysager",
};
/** Libellé sûr (valeur inconnue venue d'une base plus récente → « Pièce », jamais un plantage). */
/** Ce type d'élément est-il prévu pour ce type de pièce ? */
export const elementPermis = (type: TypeElementPiece, piece: TypePiece): boolean => {
  const p = CATALOGUE_ELEMENTS[type].pieces;
  return p === "toutes" || p.includes(piece);
};
export const libelleTypePiece = (t: string): string => (LIBELLE_TYPE_PIECE as Record<string, string | undefined>)[t] ?? "Pièce";
export type EtatMesure = "CONFIRMEE" | "ESTIMEE" | "NON_MESUREE";
/** Direction d'un mur sur le plan : haut = N. Angles à 90° seulement. */
export type DirectionMur = "E" | "S" | "O" | "N";
export type CoinMur = "DEBUT" | "FIN";
export type RelationPlacement = "CENTRE_SUR" | "A_GAUCHE_DE" | "A_DROITE_DE";
export type TypeElementPiece =
  | "FENETRE" | "PORTE" | "OUVERTURE" | "RADIATEUR" | "VENTILATION" | "PLOMBERIE"
  | "ARMOIRE_BASSE" | "ARMOIRE_HAUTE" | "ILOT" | "PENINSULE" | "EVIER" | "LAVE_VAISSELLE"
  | "CUISINIERE" | "HOTTE" | "REFRIGERATEUR" | "GARDE_MANGER"
  | "BAIN" | "DOUCHE" | "VANITE" | "TOILETTE" | "LINGERIE" | "NICHE"
  | "COLONNE" | "GAINE" | "POUTRE" | "RETOMBEE"
  | "PRISE" | "PRISE_240" | "INTERRUPTEUR" | "DRAIN" | "GAZ"
  | "ESCALIER" | "PLATEFORME";

/** Mesure : valeur en mm (entier) + état. */
export interface Mesure {
  mm: number | null;
  etat: EtatMesure;
}

/**
 * Murs en boucle fermée, sens horaire vu de dessus (intérieur à droite du sens
 * de parcours). « Début » = premier coin dans ce sens ; vu de l'intérieur face
 * au mur, le début est à GAUCHE.
 */
export interface MurSaisie {
  /** Identifiant local stable dans la saisie (ex. "m1"). */
  ref: string;
  /** Direction du mur ; pour un mur EN BIAIS, le point cardinal le plus proche de son cap. */
  direction: DirectionMur;
  longueur: Mesure;
  nom?: string | null;
  note?: string | null;
  /**
   * Mur EN BIAIS : cap en degrés (0 = est, 90 = sud, sens horaire vu de dessus). Absent ou null = mur
   * d'équerre, qui suit `direction`. Sans `capFixe`, ce cap n'est qu'un point de départ : le vrai angle
   * est calculé à partir des longueurs et des diagonales (lib/fiches/moteur.ts).
   */
  cap?: number | null;
  /** Vrai = le cap a été RELEVÉ (angle mesuré) : le calcul le respecte. */
  capFixe?: boolean;
  /** Sorte de mur (absent = plein) : demi-mur, limite ouverte sans mur (aire ouverte), mur vitré. */
  genre?: GenreMur;
  /** Absent = existant. */
  statut?: StatutMur;
  /** Hauteur propre du mur quand elle diffère du plafond (demi-mur, mur nain). */
  hauteur?: Mesure;
  epaisseur?: Mesure;
  nature?: NatureMur | null;
  /** Hors d'aplomb relevé sur la hauteur du mur (mm) ; null = pas vérifié. */
  aplombMm?: number | null;
  /**
   * Mur COURBE : flèche de l'arc au milieu de la corde (mm) ; positive = bombé vers l'extérieur de la
   * pièce, négative = vers l'intérieur ; null = mur droit. `longueur` reste la CORDE.
   */
  flecheMm?: number | null;
  /**
   * Mur NAIN (combles) : longueur du RAMPANT, mesurée le long de la pente, du haut du mur nain jusqu'au
   * plafond plat ou au faîte (mm). `hauteur` est la hauteur du mur nain.
   */
  rampantMm?: number | null;
}

export type PlafondForme = "PLAT" | "PENTE" | "CATHEDRALE";
export const LIBELLE_PLAFOND: Record<PlafondForme, string> = { PLAT: "Plat", PENTE: "En pente", CATHEDRALE: "Cathédrale" };
/** Plafond qui n'est pas plat : `hauteurPlafond` de la fiche est la hauteur la plus HAUTE, `bas` la plus basse. */
export interface PlafondSaisie { forme: PlafondForme; bas: Mesure }

export type GenreMur = "PLEIN" | "DEMI" | "OUVERT" | "VITRE" | "NAIN";
export type StatutMur = "EXISTANT" | "A_DEMOLIR" | "A_CONSTRUIRE";
export type NatureMur = "CLOISON" | "PORTEUR" | "EXTERIEUR" | "MITOYEN" | "FONDATION";
export const LIBELLE_GENRE_MUR: Record<GenreMur, string> = { PLEIN: "Mur plein", DEMI: "Demi-mur", OUVERT: "Ouvert (pas de mur)", VITRE: "Mur vitré", NAIN: "Mur nain + rampant" };
export const LIBELLE_STATUT_MUR: Record<StatutMur, string> = { EXISTANT: "Existant", A_DEMOLIR: "À démolir", A_CONSTRUIRE: "À construire" };
export const LIBELLE_NATURE_MUR: Record<NatureMur, string> = { CLOISON: "Cloison", PORTEUR: "Porteur", EXTERIEUR: "Extérieur", MITOYEN: "Mitoyen", FONDATION: "Fondation (béton)" };
/** Hauteur courante d'un demi-mur quand elle n'est pas mesurée (42 po) — pour dessiner et estimer seulement. */
export const HAUTEUR_DEMI_MUR_MM = 1067;
/** Hauteur courante d'un mur nain quand elle n'est pas mesurée (4 pi) — pour dessiner et estimer seulement. */
export const HAUTEUR_MUR_NAIN_MM = 1219;
/** Hauteur MOYENNE du plafond (mm) : pour un plafond en pente ou cathédrale, entre la plus haute et la plus basse. */
export function hauteurMoyennePlafond(f: Pick<FicheSaisie, "hauteurPlafond" | "plafond">, defautMm: number): number {
  const haut = f.hauteurPlafond.mm ?? defautMm;
  const bas = f.plafond && f.plafond.forme !== "PLAT" ? f.plafond.bas.mm : null;
  return bas === null ? haut : Math.round((haut + Math.min(bas, haut)) / 2);
}

/** Hauteur à compter pour un mur : 0 pour une limite ouverte, sa hauteur propre, sinon celle du plafond. */
export function hauteurDuMur(m: Pick<MurSaisie, "genre" | "hauteur">, plafondMm: number): number {
  if (m.genre === "OUVERT") return 0;
  if (m.hauteur && m.hauteur.mm !== null) return Math.min(m.hauteur.mm, plafondMm);
  return m.genre === "DEMI" ? Math.min(HAUTEUR_DEMI_MUR_MM, plafondMm) : m.genre === "NAIN" ? Math.min(HAUTEUR_MUR_NAIN_MM, plafondMm) : plafondMm;
}

/**
 * Rampant au-dessus d'un mur nain : à partir de la hauteur du mur nain, de la hauteur du plafond (le haut
 * du rampant) et de la longueur du rampant mesurée le long de la pente. `null` si une mesure manque ou si
 * elles ne vont pas ensemble (un rampant plus court que la montée est impossible).
 */
export function calculerRampant(hauteurNainMm: number | null | undefined, plafondMm: number | null | undefined, rampantMm: number | null | undefined):
  { monteeMm: number; avanceeMm: number; angleDeg: number; pentePour12: number } | null {
  if (hauteurNainMm == null || plafondMm == null || !rampantMm) return null;
  const montee = plafondMm - hauteurNainMm;
  if (montee <= 0 || rampantMm <= montee) return null;
  const avancee = Math.sqrt(rampantMm * rampantMm - montee * montee);
  return { monteeMm: montee, avanceeMm: Math.round(avancee), angleDeg: Math.round((Math.atan2(montee, avancee) * 180) / Math.PI * 10) / 10, pentePour12: Math.round((montee / avancee) * 12 * 10) / 10 };
}

/** Mesure de contrôle entre deux coins (une diagonale) : le coin d'un mur est son DÉBUT. */
export interface ControleSaisie {
  ref: string;
  deMurRef: string;
  aMurRef: string;
  longueur: Mesure;
  note?: string | null;
}

export interface ElementSaisie {
  ref: string;
  type: TypeElementPiece;
  nom?: string | null;
  /** null = non placé (mur pas encore relevé) ou libre (îlot avec x/y). */
  murRef: string | null;
  /** Distance depuis le DÉBUT du mur jusqu'au bord de l'élément côté début. */
  position: Mesure;
  coin?: CoinMur | null;
  relation?: RelationPlacement | null;
  referenceRef?: string | null;
  /** Élément libre (îlot) : coin haut-gauche, repère = début du premier mur. */
  x?: Mesure;
  y?: Mesure;
  rotation?: 0 | 90 | 180 | 270 | null;
  largeur: Mesure;
  profondeur: Mesure;
  hauteur: Mesure;
  hauteurSol: Mesure;
  /** Escalier : nombre de CONTREMARCHES (hauteurs à monter) ; null = pas compté. */
  nbMarches?: number | null;
  /** Escalier : échappée, la hauteur libre au-dessus des marches. */
  echappee?: Mesure;
  note?: string | null;
}

export interface FicheSaisie {
  type: TypePiece;
  nom: string;
  hauteurPlafond: Mesure;
  notes?: string | null;
  murs: MurSaisie[];
  elements: ElementSaisie[];
  /** Diagonales et autres mesures de contrôle : elles donnent les vrais angles de la pièce. */
  controles?: ControleSaisie[];
  /** Absent = plafond plat. */
  plafond?: PlafondSaisie;
  /** Plancher hors niveau : écart entre le point le plus haut et le plus bas (mm) ; null = pas vérifié ; absent = inchangé. */
  plancherEcartMm?: number | null;
}

export const NON_MESUREE: Mesure = { mm: null, etat: "NON_MESUREE" };

/** Éléments posés DANS le mur (dessinés dans l'épaisseur du mur, pas comme un meuble). */
export const ELEMENTS_DE_MUR: ReadonlySet<TypeElementPiece> = new Set([
  "FENETRE", "PORTE", "OUVERTURE", "RADIATEUR", "VENTILATION", "PLOMBERIE",
  "PRISE", "PRISE_240", "INTERRUPTEUR", "DRAIN", "GAZ",
]);

/** Éléments qui peuvent être libres (positionnés en x/y, pas contre un mur). */
export const ELEMENTS_LIBRES: ReadonlySet<TypeElementPiece> = new Set(["ILOT", "PENINSULE"]);

export interface InfoElement {
  libelle: string;
  /** Abréviation affichée dans le plan. */
  court: string;
  /** Tailles TYPES (mm), utilisées pour DESSINER quand la mesure manque — jamais enregistrées. */
  largeurType: number;
  profondeurType: number;
  pieces: TypePiece[] | "toutes";
}

/** Armoires existantes possibles hors cuisine (sous-sol, salle de lavage, garage…) ; la salle de bain garde ses éléments à elle. */
const PIECES_ARMOIRES: TypePiece[] = TYPES_PIECE.filter((t) => t !== "SALLE_DE_BAIN");
const PIECES_VANITE: TypePiece[] = ["SALLE_DE_BAIN", "SOUS_SOL", "SALLE_DE_LAVAGE", "AUTRE"];

export const CATALOGUE_ELEMENTS: Record<TypeElementPiece, InfoElement> = {
  FENETRE: { libelle: "Fenêtre", court: "Fen.", largeurType: 900, profondeurType: 0, pieces: "toutes" },
  PORTE: { libelle: "Porte", court: "Porte", largeurType: 810, profondeurType: 0, pieces: "toutes" },
  OUVERTURE: { libelle: "Ouverture", court: "Ouv.", largeurType: 900, profondeurType: 0, pieces: "toutes" },
  RADIATEUR: { libelle: "Radiateur", court: "Rad.", largeurType: 600, profondeurType: 100, pieces: "toutes" },
  VENTILATION: { libelle: "Sortie de ventilation", court: "Vent.", largeurType: 150, profondeurType: 0, pieces: "toutes" },
  PLOMBERIE: { libelle: "Entrée de plomberie", court: "Plomb.", largeurType: 100, profondeurType: 0, pieces: "toutes" },
  ARMOIRE_BASSE: { libelle: "Armoire basse", court: "Arm. B", largeurType: 600, profondeurType: 610, pieces: PIECES_ARMOIRES },
  ARMOIRE_HAUTE: { libelle: "Armoire haute", court: "Arm. H", largeurType: 600, profondeurType: 330, pieces: PIECES_ARMOIRES },
  ILOT: { libelle: "Îlot", court: "Îlot", largeurType: 1800, profondeurType: 900, pieces: PIECES_ARMOIRES },
  PENINSULE: { libelle: "Péninsule", court: "Pén.", largeurType: 1500, profondeurType: 900, pieces: ["CUISINE"] },
  EVIER: { libelle: "Évier", court: "Évier", largeurType: 760, profondeurType: 610, pieces: ["CUISINE"] },
  LAVE_VAISSELLE: { libelle: "Lave-vaisselle", court: "LV", largeurType: 610, profondeurType: 610, pieces: ["CUISINE"] },
  CUISINIERE: { libelle: "Cuisinière", court: "Cuis.", largeurType: 760, profondeurType: 660, pieces: ["CUISINE"] },
  HOTTE: { libelle: "Hotte", court: "Hotte", largeurType: 760, profondeurType: 450, pieces: ["CUISINE"] },
  REFRIGERATEUR: { libelle: "Réfrigérateur", court: "Frigo", largeurType: 760, profondeurType: 760, pieces: ["CUISINE"] },
  GARDE_MANGER: { libelle: "Garde-manger", court: "G.-M.", largeurType: 600, profondeurType: 610, pieces: PIECES_ARMOIRES },
  BAIN: { libelle: "Bain", court: "Bain", largeurType: 1524, profondeurType: 760, pieces: ["SALLE_DE_BAIN"] },
  DOUCHE: { libelle: "Douche", court: "Douche", largeurType: 1220, profondeurType: 910, pieces: ["SALLE_DE_BAIN"] },
  VANITE: { libelle: "Vanité", court: "Vanité", largeurType: 910, profondeurType: 560, pieces: PIECES_VANITE },
  TOILETTE: { libelle: "Toilette", court: "WC", largeurType: 500, profondeurType: 700, pieces: ["SALLE_DE_BAIN"] },
  LINGERIE: { libelle: "Lingerie", court: "Ling.", largeurType: 600, profondeurType: 400, pieces: ["SALLE_DE_BAIN"] },
  NICHE: { libelle: "Niche", court: "Niche", largeurType: 300, profondeurType: 100, pieces: ["SALLE_DE_BAIN"] },
  // Obstacles : ce qui empiète sur la pièce et que les armoires, le comptoir ou la céramique doivent contourner.
  COLONNE: { libelle: "Colonne", court: "Col.", largeurType: 300, profondeurType: 300, pieces: "toutes" },
  GAINE: { libelle: "Gaine / caisson vertical", court: "Gaine", largeurType: 400, profondeurType: 300, pieces: "toutes" },
  POUTRE: { libelle: "Poutre", court: "Poutre", largeurType: 2400, profondeurType: 250, pieces: "toutes" },
  RETOMBEE: { libelle: "Retombée de plafond (soffite)", court: "Retomb.", largeurType: 2400, profondeurType: 350, pieces: "toutes" },
  // Services : un point sur le mur, à une hauteur.
  PRISE: { libelle: "Prise électrique", court: "Prise", largeurType: 70, profondeurType: 0, pieces: "toutes" },
  PRISE_240: { libelle: "Prise 240 V", court: "240 V", largeurType: 90, profondeurType: 0, pieces: "toutes" },
  INTERRUPTEUR: { libelle: "Interrupteur", court: "Int.", largeurType: 70, profondeurType: 0, pieces: "toutes" },
  DRAIN: { libelle: "Drain", court: "Drain", largeurType: 60, profondeurType: 0, pieces: "toutes" },
  GAZ: { libelle: "Entrée de gaz", court: "Gaz", largeurType: 60, profondeurType: 0, pieces: "toutes" },
  // Escalier le long d'un mur (largeur = longueur de la volée, profondeur = largeur de l'escalier) ; marche ou plateforme.
  ESCALIER: { libelle: "Escalier", court: "Esc.", largeurType: 3000, profondeurType: 900, pieces: "toutes" },
  PLATEFORME: { libelle: "Marche / plateforme", court: "Marche", largeurType: 1200, profondeurType: 900, pieces: "toutes" },
};

export const LIBELLE_DIRECTION: Record<DirectionMur, string> = { E: "→ Est", S: "↓ Sud", O: "← Ouest", N: "↑ Nord" };
export const LIBELLE_ETAT: Record<EtatMesure, string> = {
  CONFIRMEE: "Confirmée sur place",
  ESTIMEE: "Estimée",
  NON_MESUREE: "Non mesurée",
};
export const LIBELLE_RELATION: Record<RelationPlacement, string> = {
  CENTRE_SUR: "centré sur",
  A_GAUCHE_DE: "à gauche de",
  A_DROITE_DE: "à droite de",
};
