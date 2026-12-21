/**
 * Croquis de mesures — ouvertures (porte, fenêtre, ouverture libre) et ARMOIRES EXISTANTES posées
 * sur un mur depuis le « + ». Module PUR (client et serveur). Ce sont des éléments ordinaires de la
 * fiche (ElementPiece) : l'éditeur, le plan 2D, la vue 3D et le dossier de plans les lisent déjà.
 *
 * Position : distance depuis le DÉBUT du mur (vu de l'intérieur face au mur : le coin de GAUCHE)
 * jusqu'au bord de l'élément — même convention que l'éditeur.
 */
import { NON_MESUREE, type ElementSaisie, type Mesure, type TypeElementPiece } from "./types";

export const GENRES_OUVERTURE = ["PORTE", "FENETRE", "OUVERTURE"] as const satisfies readonly TypeElementPiece[];
export const GENRES_ARMOIRE = ["ARMOIRE_BASSE", "ARMOIRE_HAUTE", "GARDE_MANGER", "VANITE"] as const satisfies readonly TypeElementPiece[];
/** Obstacles : ils empiètent sur la pièce (colonne, gaine) ou descendent du plafond (poutre, retombée). */
export const GENRES_OBSTACLE = ["COLONNE", "GAINE", "POUTRE", "RETOMBEE", "NICHE", "ESCALIER", "PLATEFORME"] as const satisfies readonly TypeElementPiece[];
/** Services : un point sur le mur, à une hauteur (plomberie, électricité, ventilation, gaz, chauffage). */
export const GENRES_SERVICE = ["PRISE", "PRISE_240", "INTERRUPTEUR", "PLOMBERIE", "DRAIN", "GAZ", "VENTILATION", "RADIATEUR"] as const satisfies readonly TypeElementPiece[];
export type GenreObstacle = (typeof GENRES_OBSTACLE)[number];
export type GenreService = (typeof GENRES_SERVICE)[number];
export type Genre = GenreOuverture | GenreArmoire | GenreObstacle | GenreService;
export type Famille = "ouverture" | "armoire" | "obstacle" | "service";
export type GenreOuverture = (typeof GENRES_OUVERTURE)[number];
export type GenreArmoire = (typeof GENRES_ARMOIRE)[number];

export const LIBELLE_GENRE: Record<Genre, string> = {
  COLONNE: "Colonne",
  GAINE: "Gaine / caisson",
  POUTRE: "Poutre",
  RETOMBEE: "Retombée (soffite)",
  NICHE: "Niche",
  ESCALIER: "Escalier",
  PLATEFORME: "Marche / plateforme",
  PRISE: "Prise",
  PRISE_240: "Prise 240 V",
  INTERRUPTEUR: "Interrupteur",
  PLOMBERIE: "Alimentation d'eau",
  DRAIN: "Drain",
  GAZ: "Gaz",
  VENTILATION: "Sortie de ventilation",
  RADIATEUR: "Calorifère",
  PORTE: "Porte",
  FENETRE: "Fenêtre",
  OUVERTURE: "Ouverture libre",
  ARMOIRE_BASSE: "Armoire du bas",
  ARMOIRE_HAUTE: "Armoire du haut",
  GARDE_MANGER: "Pleine hauteur (garde-manger)",
  VANITE: "Vanité",
};

export const estOuverture = (t: TypeElementPiece): t is GenreOuverture => (GENRES_OUVERTURE as readonly string[]).includes(t);
export const estArmoire = (t: TypeElementPiece): t is GenreArmoire => (GENRES_ARMOIRE as readonly string[]).includes(t);
export const estObstacle = (t: TypeElementPiece): t is GenreObstacle => (GENRES_OBSTACLE as readonly string[]).includes(t);
export const estService = (t: TypeElementPiece): t is GenreService => (GENRES_SERVICE as readonly string[]).includes(t);
export const familleDe = (t: TypeElementPiece): Famille | null => (estOuverture(t) ? "ouverture" : estArmoire(t) ? "armoire" : estObstacle(t) ? "obstacle" : estService(t) ? "service" : null);
export const GENRES_FAMILLE: Record<Famille, readonly Genre[]> = { ouverture: GENRES_OUVERTURE, armoire: GENRES_ARMOIRE, obstacle: GENRES_OBSTACLE, service: GENRES_SERVICE };
export const LIBELLE_FAMILLE: Record<Famille, string> = { ouverture: "Ouverture", armoire: "Armoire existante", obstacle: "Obstacle", service: "Plomberie, électricité, ventilation" };
/** Poutre et retombée : la mesure utile est la hauteur LIBRE dessous, pas leur place au sol. */
export const estAuPlafond = (t: TypeElementPiece) => t === "POUTRE" || t === "RETOMBEE";

/** Mesures à prendre pour un genre, DANS L'ORDRE où on les prend sur place (sert à l'enchaînement au ruban). */
export type ChampElement = "largeur" | "distance" | "profondeur" | "hauteur" | "hauteurSol" | "echappee";
export function champsDuGenre(t: TypeElementPiece): ChampElement[] {
  if (t === "FENETRE") return ["largeur", "distance", "hauteur", "hauteurSol"];
  if (t === "PORTE" || t === "OUVERTURE") return ["largeur", "distance", "hauteur"];
  if (estArmoire(t)) return ["largeur", "distance", "profondeur", "hauteur"];
  if (estAuPlafond(t)) return ["largeur", "distance", "profondeur", "hauteurSol", "hauteur"];
  if (t === "ESCALIER") return ["largeur", "distance", "profondeur", "hauteur", "echappee"];
  if (t === "PLATEFORME") return ["largeur", "distance", "profondeur", "hauteur"];
  if (t === "NICHE") return ["largeur", "distance", "hauteur", "hauteurSol", "profondeur"];
  if (estObstacle(t)) return ["largeur", "distance", "profondeur"];
  if (t === "RADIATEUR") return ["largeur", "distance", "hauteurSol"];
  return ["distance", "hauteurSol"]; // service : un point, à une hauteur
}

/**
 * Dimensions COURANTES proposées (mm) pour aller vite : enregistrées comme ESTIMÉES (jamais « confirmées »)
 * tant qu'elles n'ont pas été tapées au pavé.
 */
export const DIMENSIONS_COURANTES: Record<GenreArmoire, { largeur: number; profondeur: number; hauteur: number }> = {
  ARMOIRE_BASSE: { largeur: 610, profondeur: 610, hauteur: 876 }, // 24 po, 24 po, 34 1/2 po
  ARMOIRE_HAUTE: { largeur: 610, profondeur: 330, hauteur: 762 }, // 24 po, 13 po, 30 po
  GARDE_MANGER: { largeur: 610, profondeur: 610, hauteur: 2134 }, // 24 po, 24 po, 84 po
  VANITE: { largeur: 914, profondeur: 533, hauteur: 813 }, // 36 po, 21 po, 32 po
};

const estimee = (mm: number): Mesure => ({ mm, etat: "ESTIMEE" });

/** Nom écrit sur l'élément : une armoire relevée est TOUJOURS marquée « existante » (jamais confondue avec du neuf). */
export function nomArmoire(genre: GenreArmoire, bloc: boolean): string {
  const base = {
    ARMOIRE_BASSE: bloc ? "Armoires du bas existantes" : "Armoire du bas existante",
    ARMOIRE_HAUTE: bloc ? "Armoires du haut existantes" : "Armoire du haut existante",
    GARDE_MANGER: bloc ? "Armoires pleine hauteur existantes" : "Armoire pleine hauteur existante",
    VANITE: bloc ? "Vanités existantes" : "Vanité existante",
  }[genre];
  return bloc ? `${base} — bloc continu` : base;
}
export const estBloc = (e: Pick<ElementSaisie, "nom">) => /bloc continu/i.test(e.nom ?? "");

/** Nouvel élément posé sur `murRef` (dimensions courantes proposées pour une armoire). */
export function nouvelElement(ref: string, genre: Genre, murRef: string, bloc = false): ElementSaisie {
  const d = estArmoire(genre) ? DIMENSIONS_COURANTES[genre] : null;
  return {
    ref, type: genre, nom: d ? nomArmoire(genre as GenreArmoire, bloc) : null, murRef,
    position: NON_MESUREE, coin: null, relation: null, referenceRef: null,
    largeur: d && !bloc ? estimee(d.largeur) : NON_MESUREE,
    profondeur: d ? estimee(d.profondeur) : NON_MESUREE,
    hauteur: d ? estimee(d.hauteur) : NON_MESUREE,
    hauteurSol: NON_MESUREE,
    note: null,
  };
}

/**
 * Change le genre d'un élément : une armoire reprend les dimensions courantes de son nouveau genre là où
 * rien n'a été confirmé ; une ouverture perd ce qui ne la concerne pas (profondeur).
 */
export function changerGenre(e: ElementSaisie, genre: Genre): ElementSaisie {
  if (estObstacle(genre) || estService(genre)) {
    // Obstacle ou service : on garde ce qui a été mesuré et que le nouveau genre utilise encore.
    const utiles = new Set(champsDuGenre(genre));
    const garde = (c: ChampElement, m: Mesure) => (utiles.has(c) && m.etat === "CONFIRMEE" ? m : NON_MESUREE);
    return { ...e, type: genre, nom: null, ...(genre === "ESCALIER" ? {} : { nbMarches: null, echappee: undefined }), largeur: garde("largeur", e.largeur), profondeur: garde("profondeur", e.profondeur), hauteur: garde("hauteur", e.hauteur), hauteurSol: garde("hauteurSol", e.hauteurSol) };
  }
  if (estArmoire(genre)) {
    const d = DIMENSIONS_COURANTES[genre];
    const bloc = estBloc(e);
    const garde = (m: Mesure, v: number | null) => (m.etat === "CONFIRMEE" ? m : v === null ? NON_MESUREE : estimee(v));
    return { ...e, type: genre, nom: nomArmoire(genre, bloc), largeur: garde(e.largeur, bloc ? null : d.largeur), profondeur: garde(e.profondeur, d.profondeur), hauteur: garde(e.hauteur, d.hauteur) };
  }
  const nettoie = (m: Mesure) => (m.etat === "CONFIRMEE" ? m : NON_MESUREE);
  return {
    ...e, type: genre, nom: null,
    largeur: nettoie(e.largeur), profondeur: NON_MESUREE,
    hauteur: genre === "FENETRE" ? nettoie(e.hauteur) : NON_MESUREE,
    hauteurSol: genre === "FENETRE" ? nettoie(e.hauteurSol) : NON_MESUREE,
  };
}

/**
 * Distance comptée depuis le coin de DROITE → position depuis le début du mur. Il faut la longueur du mur
 * et la largeur de l'élément : sinon null (on ne devine pas).
 */
export function positionDepuisDroite(distanceMm: number, largeurMm: number | null, longueurMurMm: number | null): number | null {
  if (largeurMm === null || longueurMurMm === null) return null;
  const p = longueurMurMm - distanceMm - largeurMm;
  return p >= 0 ? p : null;
}

/**
 * Où dessiner l'élément sur son mur : fractions [t0, t1] de la longueur, et `aLEchelle` faux quand la
 * position ou la longueur du mur manquent (dessin schématique, centré).
 */
export function segmentSurMur(e: Pick<ElementSaisie, "type" | "position" | "largeur">, longueurMurMm: number | null, largeurTypeMm: number): { t0: number; t1: number; aLEchelle: boolean } {
  const w = e.largeur.mm ?? largeurTypeMm;
  if (longueurMurMm && longueurMurMm > 0 && e.position.mm !== null) {
    const t0 = Math.min(1, Math.max(0, e.position.mm / longueurMurMm));
    const t1 = Math.min(1, Math.max(t0, (e.position.mm + w) / longueurMurMm));
    return { t0, t1, aLEchelle: true };
  }
  const f = longueurMurMm ? Math.min(0.9, w / longueurMurMm) : 0.3;
  return { t0: 0.5 - f / 2, t1: 0.5 + f / 2, aLEchelle: false };
}
