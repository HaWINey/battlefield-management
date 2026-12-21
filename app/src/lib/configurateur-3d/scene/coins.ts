/**
 * Armoires de COIN (module « armoireCoin ») : là où deux murs se rencontrent, l'armoire de coin fait le lien entre les
 * deux rangées. Module PUR (aucun three.js) : géométrie, boîtes du build, façades (qui s'ouvrent comme en vrai),
 * intérieur, détection des coins mal résolus et pose automatique (opération `coin.poser`).
 *
 * Types réels :
 *  - aveugle : caisson le long d'UN mur (bas 39 à 48 po, défaut 42 ; haut 30), dont le bout côté coin est caché derrière
 *    la rangée de l'autre mur ; façade = remplissage (3 po, pour que les poignées ne se cognent pas et que la porte ne
 *    bute pas sur la rangée voisine) + panneau mort au besoin + porte ; aménagement : tablette, plateaux « LeMans »
 *    (pivotants) ou paniers coulissants. Le côté du mort (gauche / droite, vu de face) vient du mur choisi.
 *  - carrousel (bas) : 36 × 36 po en L, porte pliante en L (deux battants qui se replient, puis pivotent), deux plateaux
 *    tournants à pointe coupée. Exige 24 po de profondeur et 33 po au moins sur chaque mur.
 *  - diagonale : porte à 45° entre les deux rangées (bas 36 × 36, haut 24 × 24).
 *  - tablettesOuvertes (haut) : tablettes ouvertes arrondies dans le coin (24 × 24), rien ne s'ouvre.
 *
 * Repère du coin : origine C = rencontre des deux murs (face intérieure), X le long de `mur` (en s'éloignant du coin),
 * Y le long de `murCoin` (en s'éloignant du coin, donc vers la pièce pour `mur`). Emprise : jambe A = X ∈ [0, LA] ×
 * Y ∈ [0, D] le long de `mur`, jambe B = X ∈ [0, D] × Y ∈ [D, LB] le long de `murCoin` (absente pour un aveugle posé
 * seul : LB = D). Le type choisi par le client (style typeCoinBas / typeCoinHaut) garde l'emprise : un carrousel ou une
 * diagonale demande une emprise en L ; un aveugle dans une emprise en L reçoit un caisson ordinaire sur la jambe B.
 */

import type { Boite } from "../build/types";
import { ErreurScene } from "../build/types";
import { boiteLocale, faceDe } from "../build/repere";
import type { Face, Materiau, Mur, Point } from "./schema";

// ------------------------------------------------------------------ registre

export const TYPES_COIN = ["aveugle", "carrousel", "diagonale", "tablettesOuvertes"] as const;
export type TypeCoin = (typeof TYPES_COIN)[number];
export const NIVEAUX_COIN = ["bas", "haut"] as const;
export type NiveauCoin = (typeof NIVEAUX_COIN)[number];
export const AMENAGEMENTS_COIN = ["aucun", "leMans", "tiroirsAveugles"] as const;
export type AmenagementCoin = (typeof AMENAGEMENTS_COIN)[number];

export const NOMS_COIN: Record<TypeCoin, string> = {
  aveugle: "Coin aveugle (porte et panneau mort)",
  carrousel: "Carrousel (plateaux tournants)",
  diagonale: "Coin en diagonale (porte à 45°)",
  tablettesOuvertes: "Tablettes ouvertes arrondies",
};
export const NOMS_AMENAGEMENT: Record<AmenagementCoin, string> = {
  aucun: "tablette",
  leMans: "plateaux LeMans pivotants",
  tiroirsAveugles: "paniers coulissants de coin",
};
/** Types permis par niveau. */
export const TYPES_PAR_NIVEAU: Record<NiveauCoin, readonly TypeCoin[]> = {
  bas: ["aveugle", "carrousel", "diagonale"],
  haut: ["aveugle", "diagonale", "tablettesOuvertes"],
};

/** Valeurs offertes au client (styles typeCoinBas / typeCoinHaut) : type + aménagement de l'aveugle. */
export const VALEURS_COIN_BAS = [
  { cle: "origine", nom: "Selon le plan" },
  { cle: "aveugle", nom: "Coin aveugle avec tablette" },
  { cle: "aveugleLeMans", nom: "Coin aveugle avec plateaux LeMans" },
  { cle: "aveugleTiroirs", nom: "Coin aveugle avec paniers coulissants" },
  { cle: "carrousel", nom: "Carrousel (plateaux tournants)" },
  { cle: "diagonale", nom: "Coin en diagonale" },
] as const;
export const VALEURS_COIN_HAUT = [
  { cle: "origine", nom: "Selon le plan" },
  { cle: "aveugle", nom: "Coin aveugle" },
  { cle: "diagonale", nom: "Coin en diagonale" },
  { cle: "tablettesOuvertes", nom: "Tablettes ouvertes arrondies" },
] as const;

/** Valeur de style → type et aménagement (null : « origine » ou inconnue). */
export function typeDeValeur(v: string | null | undefined): { type: TypeCoin; amenagement?: AmenagementCoin } | null {
  switch (v) {
    case "aveugle": return { type: "aveugle", amenagement: "aucun" };
    case "aveugleLeMans": return { type: "aveugle", amenagement: "leMans" };
    case "aveugleTiroirs": return { type: "aveugle", amenagement: "tiroirsAveugles" };
    case "carrousel": case "diagonale": case "tablettesOuvertes": return { type: v };
    default: return null;
  }
}

// ------------------------------------------------------------------ mesures usuelles (po)

export const COIN = {
  hauteurBas: 34.5,
  epaisseurComptoir: 1.5,
  profondeurBas: 26,
  profondeurHaut: 13,
  zHaut: 54,
  hauteurHaut: 42,
  /** Carrousel : 33 po au moins par mur, 24 po de profondeur. */
  carrouselMin: 33,
  profondeurCarrousel: 24,
  /** Aveugle du bas : 39 à 48 po le long du mur. */
  aveugleMin: 39,
  aveugleMax: 48,
  remplissage: 3,
  porteMax: 18,
  plinthe: 4,
} as const;

/** Champs du module « armoireCoin » (schéma : scene/schema.ts). */
export interface ModuleCoin {
  type: "armoireCoin";
  id?: string;
  z?: number;
  materiau?: Materiau;
  mur: string;
  murCoin: string;
  niveau?: NiveauCoin;
  coin: TypeCoin;
  longueur?: number;
  longueurCoin?: number;
  profondeur?: number;
  hauteur?: number | "plafond";
  amenagement?: AmenagementCoin;
  remplissage?: number;
  comptoir?: boolean;
  tiroir?: boolean;
}

/** Niveau d'un module de coin (défaut : haut pour des tablettes ouvertes, sinon bas). */
export function niveauDe(m: Pick<ModuleCoin, "niveau" | "coin">): NiveauCoin {
  return m.niveau ?? (m.coin === "tablettesOuvertes" ? "haut" : "bas");
}

// ------------------------------------------------------------------ géométrie

export interface CadreCoin {
  /** Coin (rencontre des faces intérieures des deux murs). */
  c: Point;
  /** Le long de `mur`, en s'éloignant du coin. */
  ux: Point;
  /** Le long de `murCoin`, en s'éloignant du coin (= vers la pièce pour `mur`). */
  uy: Point;
}

const EPS = 1e-6;
const unit = (m: Mur): Point => { const dx = m.a[0] - m.de[0], dy = m.a[1] - m.de[1], L = Math.hypot(dx, dy); return [dx / L, dy / L]; };
const dist = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** Repère d'un coin formé par deux murs (lève ErreurScene si ce n'est pas un coin intérieur d'équerre). */
export function cadreCoin(mur: Mur, murCoin: Mur, ou = ""): CadreCoin {
  const u1 = unit(mur), u2 = unit(murCoin);
  const det = u1[0] * u2[1] - u1[1] * u2[0];
  if (Math.abs(det) < 0.99) throw new ErreurScene(`Coin « ${mur.id} » / « ${murCoin.id} » : les deux murs doivent se rencontrer d'équerre${ou}.`, ou);
  // de1 + s u1 = de2 + r u2
  const bx = murCoin.de[0] - mur.de[0], by = murCoin.de[1] - mur.de[1];
  const s = (bx * u2[1] - by * u2[0]) / det;
  const c: Point = [mur.de[0] + u1[0] * s, mur.de[1] + u1[1] * s];
  const loin = (m: Mur): Point => (dist(m.de, c) > dist(m.a, c) ? m.de : m.a);
  const dir = (m: Mur, u: Point): Point => { const f = loin(m); const sg = (f[0] - c[0]) * u[0] + (f[1] - c[1]) * u[1] >= 0 ? 1 : -1; return [u[0] * sg, u[1] * sg]; };
  const z0 = (v: number) => (Math.abs(v) < EPS ? 0 : v);
  const ux: Point = dir(mur, u1).map(z0) as Point, uy: Point = dir(murCoin, u2).map(z0) as Point;
  // la pièce doit être dans l'angle : normale (-dy, dx) de chaque mur vers l'autre jambe
  const n1: Point = [-u1[1], u1[0]], n2: Point = [-u2[1], u2[0]];
  if (n1[0] * uy[0] + n1[1] * uy[1] < 0.9 || n2[0] * ux[0] + n2[1] * ux[1] < 0.9) {
    throw new ErreurScene(`Coin « ${mur.id} » / « ${murCoin.id} » : ce n'est pas un coin intérieur de la pièce${ou}.`, ou);
  }
  if (!faceDe(n1)) throw new ErreurScene(`Coin « ${mur.id} » : les armoires de coin se posent entre des murs droits (horizontaux ou verticaux)${ou}.`, ou);
  return { c: [round3(c[0]), round3(c[1])], ux, uy };
}

/** Point du plan pour (X, Y) du repère du coin. */
export function pointCoin(f: CadreCoin, X: number, Y: number): Point {
  return [f.c[0] + f.ux[0] * X + f.uy[0] * Y, f.c[1] + f.ux[1] * X + f.uy[1] * Y];
}

/** Distance (le long du mur, depuis son début `de`) d'un point X du repère du coin. */
export function positionSurMur(mur: Mur, f: CadreCoin, X: number): number {
  const u = unit(mur);
  const ax = Math.abs(u[0] * f.ux[0] + u[1] * f.ux[1]) > 0.5 ? f.ux : f.uy;
  const p: Point = [f.c[0] + ax[0] * X, f.c[1] + ax[1] * X];
  return (p[0] - mur.de[0]) * u[0] + (p[1] - mur.de[1]) * u[1];
}

/** Coin résolu : tout ce qu'il faut pour dessiner, compter et vérifier. */
export interface CoinResolu {
  id: string;
  niveau: NiveauCoin;
  type: TypeCoin;
  /** Type dessiné dans le plan (avant le choix du client). */
  typePlan: TypeCoin;
  amenagement: AmenagementCoin;
  cadre: CadreCoin;
  /** Longueur le long de `mur` (LA) et de `murCoin` (LB), profondeur D. */
  LA: number;
  LB: number;
  D: number;
  z: number;
  h: number;
  remplissage: number;
  comptoir: boolean;
  tiroir: boolean;
  /** Emprise en L (jambe B présente). */
  enL: boolean;
  /** Aveugle : côté du panneau mort vu de face (le coin est à gauche ou à droite). */
  cote: "gauche" | "droite";
  m: Materiau;
  mur: string;
  murCoin: string;
}

/** Longueurs par défaut selon le type et le niveau. */
export function longueursDefaut(type: TypeCoin, niveau: NiveauCoin, D: number): { LA: number; LB: number } {
  if (type === "aveugle") return { LA: niveau === "bas" ? 42 : 30, LB: D };
  if (type === "carrousel") return { LA: 36, LB: 36 };
  return niveau === "bas" ? { LA: 36, LB: 36 } : { LA: 24, LB: 24 };
}

/** Types possibles dans une emprise : en L (tous ceux du niveau), sinon l'aveugle seulement. */
export function typesPossibles(c: Pick<CoinResolu, "niveau" | "enL">): TypeCoin[] {
  return c.enL ? [...TYPES_PAR_NIVEAU[c.niveau]] : ["aveugle"];
}

/** Raison pour laquelle un type ne va pas dans ce coin (null = possible). */
export function raisonTypeImpossible(c: Pick<CoinResolu, "niveau" | "enL" | "LA" | "LB" | "D">, type: TypeCoin): string | null {
  if (!TYPES_PAR_NIVEAU[c.niveau].includes(type)) return `« ${NOMS_COIN[type]} » ne se fait pas ${c.niveau === "bas" ? "en bas" : "en haut"}.`;
  if (type !== "aveugle" && !c.enL) return `il faut une armoire en L dans le coin (${COIN.carrouselMin} po libres sur chaque mur) ; ce coin est un aveugle de ${fr(c.LA)} po.`;
  if (type === "carrousel") {
    if (c.D < COIN.profondeurCarrousel - 0.01) return `le carrousel demande des armoires du bas de ${COIN.profondeurCarrousel} po de profondeur (ici ${fr(c.D)} po).`;
    if (Math.min(c.LA, c.LB) < COIN.carrouselMin - 0.01) return `le carrousel demande ${COIN.carrouselMin} po sur chaque mur (ici ${fr(c.LA)} × ${fr(c.LB)} po).`;
  }
  if (type === "aveugle" && c.LA - c.D - COIN.remplissage < 12) return `la porte d'un coin aveugle serait trop étroite : il faut au moins ${fr(c.D + COIN.remplissage + 12)} po le long du mur (ici ${fr(c.LA)} po).`;
  if (type === "diagonale" && Math.min(c.LA, c.LB) - c.D < 8) return `la porte en diagonale demande au moins ${fr(c.D + 8)} po sur chaque mur (ici ${fr(c.LA)} × ${fr(c.LB)} po).`;
  return null;
}

/**
 * Résout un module de coin (murs de la scène, plafond, type choisi par le client). Le type choisi est gardé seulement
 * s'il va dans l'emprise ; sinon le type du plan (la règle « coin-type » grise la valeur côté client).
 */
export function resoudreCoin(mod: ModuleCoin, murs: Map<string, Mur>, plafond: number, choix?: { type: TypeCoin; amenagement?: AmenagementCoin } | null, ou = ""): CoinResolu {
  const m1 = murs.get(mod.mur), m2 = murs.get(mod.murCoin);
  if (!m1) throw new ErreurScene(`Le mur « ${mod.mur} » n'existe pas${ou}.`, ou);
  if (!m2) throw new ErreurScene(`Le mur « ${mod.murCoin} » n'existe pas${ou}.`, ou);
  const niveau = niveauDe(mod);
  if (!TYPES_PAR_NIVEAU[niveau].includes(mod.coin)) throw new ErreurScene(`« ${NOMS_COIN[mod.coin]} » ne se fait pas ${niveau === "bas" ? "en bas" : "en haut"}${ou}.`, ou);
  const cadre = cadreCoin(m1, m2, ou);
  const D = mod.profondeur ?? (niveau === "bas" ? COIN.profondeurBas : COIN.profondeurHaut);
  const def = longueursDefaut(mod.coin, niveau, D);
  const LA = mod.longueur ?? def.LA;
  const LB = Math.max(D, mod.longueurCoin ?? def.LB);
  if (LA < D + 3) throw new ErreurScene(`Armoire de coin « ${mod.id ?? ""} » : la longueur (${fr(LA)} po) doit dépasser la profondeur (${fr(D)} po)${ou}.`, ou);
  const z = mod.z ?? (niveau === "bas" ? 0 : COIN.zHaut);
  const h = mod.hauteur === "plafond" ? plafond - z : mod.hauteur ?? (niveau === "bas" ? COIN.hauteurBas : COIN.hauteurHaut);
  const enL = LB > D + 0.5;
  const base = { niveau, enL, LA, LB, D };
  let type = mod.coin, amenagement = mod.amenagement ?? "aucun";
  if (choix && !raisonTypeImpossible(base, choix.type)) { type = choix.type; if (choix.amenagement) amenagement = choix.amenagement; }
  // côté du mort vu de face : la droite de l'observateur qui regarde le mur = sens de `de` vers `a` du mur
  const u = unit(m1);
  const cote = cadre.ux[0] * u[0] + cadre.ux[1] * u[1] > 0 ? "gauche" : "droite";
  return {
    id: mod.id ?? "coin", niveau, type, typePlan: mod.coin, amenagement: type === "aveugle" && niveau === "bas" ? amenagement : "aucun", cadre, LA, LB, D, z, h,
    remplissage: mod.remplissage ?? COIN.remplissage, comptoir: niveau === "bas" && mod.comptoir !== false, tiroir: niveau === "bas" && mod.tiroir !== false && type === "aveugle",
    enL, cote, m: mod.materiau ?? (niveau === "bas" ? "armoiresBas" : "armoiresHaut"), mur: mod.mur, murCoin: mod.murCoin,
  };
}

/** Boîtes du coin (build) : deux jambes (corps dessiné par le moteur de coin), comptoir, caisson d'appoint. */
export function boitesCoin(c: CoinResolu, base: { zone?: string; module: string }): Boite[] {
  const r = { o: c.cadre.c, u: c.cadre.ux, n: c.cadre.uy };
  const k = c.niveau === "bas" ? "caisson" : "haut";
  const faceA = faceDe(c.cadre.uy) as Face, faceB = faceDe(c.cadre.ux) as Face;
  const out: Boite[] = [];
  const push = (b: Boite | null) => { if (b) out.push(b); };
  const z0 = c.z, z1 = c.z + c.h;
  const aveugleEnL = c.type === "aveugle" && c.enL;
  push(boiteLocale(r, 0, c.LA, 0, c.D, z0, z1, { ...base, k, m: c.m, face: faceA, sansPortes: true, coinPart: true, coin: c }));
  if (c.enL) {
    // aveugle dans une emprise en L : la jambe B est un caisson ordinaire (portes du moteur), sinon une partie du coin
    push(boiteLocale(r, 0, c.D, c.D, c.LB, z0, z1, aveugleEnL
      ? { ...base, k, m: c.m, face: faceB, ...(c.niveau === "bas" ? { tiroir: c.LB - c.D >= 12 } : {}) }
      : { ...base, k, m: c.m, face: faceB, sansPortes: true, coinPart: true }));
  }
  if (c.comptoir) {
    const zc = z1, ec = COIN.epaisseurComptoir;
    push(boiteLocale(r, 0, c.LA, 0, c.D, zc, zc + ec, { ...base, k: "comptoir", m: "comptoir", face: faceA }));
    if (c.enL) push(boiteLocale(r, 0, c.D, c.D, c.LB, zc, zc + ec, { ...base, k: "comptoir", m: "comptoir", face: faceB }));
  }
  return out;
}

// ------------------------------------------------------------------ façades et intérieur (dessin)

/** Une façade du coin : segment p → q du plan (normale extérieure = (−dy, dx)), de z0 à z1. */
export interface FacadeCoin {
  /** Rang (identifiant `<module>#coin:<cle>`). */
  cle: string;
  genre: "porte" | "remplissage" | "mort" | "jambeB";
  p: Point;
  q: Point;
  /** Bas et haut du caisson (la façade se place comme sur une armoire de ces hauteurs). */
  z: number;
  h: number;
  /** Charnière au bout « a » (p) ou « b » (q). */
  charniere?: "a" | "b";
  tiroir?: boolean;
  /** Carrousel : battant replié contre le premier (pivot sur la face avant). */
  replie?: boolean;
}

/** Façades du coin, en ordre ; une porte du carrousel = deux battants (le second replié). */
export function facadesCoin(c: CoinResolu): FacadeCoin[] {
  const P = (X: number, Y: number) => pointCoin(c.cadre, X, Y);
  // orienter p → q pour que la normale (−dy, dx) sorte vers la pièce
  const seg = (a: Point, b: Point, dehors: Point): [Point, Point] => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    return -dy * dehors[0] + dx * dehors[1] >= 0 ? [a, b] : [b, a];
  };
  const out: FacadeCoin[] = [];
  const { LA, LB, D, z, h } = c;
  const bout = (p: Point, q: Point, X: number, Y: number): "a" | "b" => (dist(p, P(X, Y)) < dist(q, P(X, Y)) ? "a" : "b");
  if (c.type === "aveugle") {
    // côté coin : caché (D), remplissage, panneau mort, porte (charnière au bout loin du coin)
    const visible = LA - D, r = Math.min(c.remplissage, Math.max(0, visible - 9));
    let porte = Math.min(COIN.porteMax, visible - r), mort = visible - r - porte;
    if (mort < 2) { porte += mort; mort = 0; }
    const x1 = D + r, x2 = x1 + mort;
    if (r > 0.1) { const [p, q] = seg(P(D, D), P(x1, D), c.cadre.uy); out.push({ cle: "r", genre: "remplissage", p, q, z, h }); }
    if (mort > 0.1) { const [p, q] = seg(P(x1, D), P(x2, D), c.cadre.uy); out.push({ cle: "m", genre: "mort", p, q, z, h, tiroir: c.tiroir }); }
    const [p, q] = seg(P(x2, D), P(LA, D), c.cadre.uy);
    out.push({ cle: "p", genre: "porte", p, q, z, h, charniere: bout(p, q, LA, D), tiroir: c.tiroir });
  } else if (c.type === "carrousel") {
    // battant A (le long de `mur`, charnière au bout loin du coin) ; battant B (le long de `murCoin`), replié sur A
    const ep = 0.81;
    const [pa, qa] = seg(P(D, D), P(LA, D), c.cadre.uy);
    out.push({ cle: "p", genre: "porte", p: pa, q: qa, z, h, charniere: bout(pa, qa, LA, D) });
    const [pb, qb] = seg(P(D, D + ep), P(D, LB), c.cadre.ux);
    out.push({ cle: "pb", genre: "porte", p: pb, q: qb, z, h, charniere: bout(pb, qb, D, D + ep), replie: true });
  } else if (c.type === "diagonale") {
    const [p, q] = seg(P(LA, D), P(D, LB), [(c.cadre.ux[0] + c.cadre.uy[0]) / Math.SQRT2, (c.cadre.ux[1] + c.cadre.uy[1]) / Math.SQRT2]);
    out.push({ cle: "p", genre: "porte", p, q, z, h, charniere: "a" });
  }
  return out;
}

/** Contour du corps du coin (repère du coin, X, Y) : rectangle (aveugle), L (carrousel), pentagone (diagonale). */
export function contourCoin(c: Pick<CoinResolu, "type" | "LA" | "LB" | "D" | "enL">, retrait = 0): [number, number][] {
  const { LA, LB, D } = c, r = retrait;
  if (c.type === "aveugle") return [[0, 0], [LA, 0], [LA, D - r], [0, D - r]];
  if (c.type === "carrousel") return [[0, 0], [LA, 0], [LA, D - r], [D - r, D - r], [D - r, LB], [0, LB]];
  if (c.type === "diagonale") return [[0, 0], [LA, 0], [LA, D - r], [D - r, LB], [0, LB]];
  // tablettes ouvertes : quart de rond entre les deux jambes (centre (D, D), rayon LA − D)
  const pts: [number, number][] = [[0, 0], [LA, 0], [LA, D]];
  const R = LA - D, RB = LB - D;
  for (let i = 1; i < 12; i++) { const a = (i / 12) * (Math.PI / 2); pts.push([D + R * Math.cos(a), D + RB * Math.sin(a)]); }
  pts.push([D, LB], [0, LB]);
  return pts;
}

/** Contour dans le plan. */
export function contourPlan(c: CoinResolu, retrait = 0): Point[] {
  return contourCoin(c, retrait).map(([X, Y]) => pointCoin(c.cadre, X, Y));
}

/** Plateaux de l'intérieur : carrousel (disque à pointe coupée, tourne), LeMans (pivote et sort), paniers (glissent). */
export interface PlateauCoin {
  genre: "carrousel" | "leMans" | "panier";
  /** Centre (plan) fermé. */
  centre: Point;
  /** Rayon (carrousel) ou demi-largeur et demi-profondeur (LeMans, panier). */
  rx: number;
  ry: number;
  z: number;
  /** Orientation (radians, plan) de la coupe du carrousel / du grand axe. */
  angle: number;
  /** Mouvement à l'ouverture : rotation (rad) et déplacement (plan). */
  tourne: number;
  sort: Point;
}

export function plateauxCoin(c: CoinResolu): PlateauCoin[] {
  const out: PlateauCoin[] = [];
  const zb = c.z + (c.niveau === "bas" ? COIN.plinthe + 1 : 1), haut = c.h - (c.niveau === "bas" ? COIN.plinthe : 0);
  const niveaux = [zb, zb + haut / 2 - 1];
  const ang = Math.atan2(c.cadre.ux[1] + c.cadre.uy[1], c.cadre.ux[0] + c.cadre.uy[0]);
  if (c.type === "carrousel") {
    const centre = pointCoin(c.cadre, Math.min(c.LA, c.LB) / 2, Math.min(c.LA, c.LB) / 2);
    const r = Math.min(c.LA, c.LB) / 2 - 2.5;
    for (const z of niveaux) out.push({ genre: "carrousel", centre, rx: r, ry: r, z, angle: ang, tourne: Math.PI / 2, sort: [0, 0] });
  } else if (c.type === "aveugle" && c.niveau === "bas" && c.amenagement !== "aucun") {
    const fac = facadesCoin(c).find((f) => f.genre === "porte")!;
    const largeur = dist(fac.p, fac.q);
    const xm = c.LA - largeur / 2;
    const out1 = c.amenagement === "leMans" ? c.D * 0.75 : c.D * 0.7;
    for (const z of niveaux) {
      if (c.amenagement === "leMans") {
        out.push({ genre: "leMans", centre: pointCoin(c.cadre, xm - 4, c.D / 2), rx: Math.min(11, largeur / 2 + 4), ry: c.D / 2 - 3, z, angle: Math.atan2(c.cadre.ux[1], c.cadre.ux[0]), tourne: 0.5, sort: [c.cadre.uy[0] * out1, c.cadre.uy[1] * out1] });
      } else {
        out.push({ genre: "panier", centre: pointCoin(c.cadre, xm, c.D / 2), rx: largeur / 2 - 1.5, ry: c.D / 2 - 2, z, angle: Math.atan2(c.cadre.ux[1], c.cadre.ux[0]), tourne: 0, sort: [c.cadre.uy[0] * out1, c.cadre.uy[1] * out1] });
      }
    }
  }
  return out;
}

/** Hauteurs des tablettes ouvertes (dessus compris). */
export function niveauxTablettes(c: Pick<CoinResolu, "z" | "h">): number[] {
  const n = Math.max(2, Math.round(c.h / 13));
  return Array.from({ length: n + 1 }, (_, i) => c.z + (c.h - 0.75) * (i / n));
}

// ------------------------------------------------------------------ métré

/** Façades comptées (métré, devis de l'ébéniste). */
export function compteCoin(c: CoinResolu): { portes: number; tiroirs: number; poignees: number; remplissages: number; panneauxMorts: number; texte: string } {
  const f = facadesCoin(c);
  const portes = c.type === "carrousel" ? 1 : f.filter((x) => x.genre === "porte").length;
  const tiroirs = f.filter((x) => x.genre === "porte" && x.tiroir).length;
  return { portes, tiroirs, poignees: portes + tiroirs, remplissages: f.filter((x) => x.genre === "remplissage").length, panneauxMorts: f.filter((x) => x.genre === "mort").length, texte: texteCoin(c) };
}

/** « Coin aveugle (porte et panneau mort), mort à gauche, plateaux LeMans pivotants, 42 × 26 po ». */
export function texteCoin(c: CoinResolu): string {
  const dims = c.enL ? `${fr(c.LA)} × ${fr(c.LB)} po, profondeur ${fr(c.D)} po` : `${fr(c.LA)} po le long du mur, profondeur ${fr(c.D)} po`;
  const parts = [NOMS_COIN[c.type]];
  if (c.type === "aveugle") parts.push(`mort à ${c.cote}`, NOMS_AMENAGEMENT[c.amenagement], `remplissage de ${fr(c.remplissage)} po`);
  if (c.type === "carrousel") parts.push("porte pliante en L, 2 plateaux tournants");
  parts.push(dims);
  return parts.join(", ");
}

// ------------------------------------------------------------------ détection et pose (opération coin.poser)

/** Module posé le long d'un mur (forme minimale lue par la détection). */
export interface ModuleMural { type: string; id?: string; mur?: string; de?: number; a?: number; profondeur?: number; z?: number }

export interface CoinDetecte {
  mur: string;
  murCoin: string;
  niveau: NiveauCoin;
  /** Module qui va jusqu'au coin sur `mur` et celui le plus proche sur `murCoin`. */
  moduleA: string;
  moduleB: string;
  /** Distance du bout de B au coin (po). */
  ecartB: number;
  profondeurA: number;
  profondeurB: number;
  /** Problème lisible (null : coin bien fait, rien à signaler). */
  probleme: string | null;
  /** Type de coin proposé. */
  propose: TypeCoin;
}

const BAS = new Set(["armoireBas"]);
/** Modules qui empêchent d'allonger le coin sur l'autre mur. */
const OBSTACLES = new Set(["colonne", "frigoEncastre", "cellier", "garageElectros", "plaqueEtFour", "cuisiniere", "laveVaisselle", "evier", "armoireJusquauComptoir", "buffet", "portesCoulissantes", "refroidisseur", "tiroirElectro", "stationCafe"]);
const HAUTS = new Set(["armoireHaut"]);
/** Électros dont la porte ou la poignée se cogne contre la porte d'un coin du bas collé (remplissage de 3 po). */
const ELECTROS_VOISINS = new Set(["cuisiniere", "plaqueEtFour", "laveVaisselle", "frigoEncastre", "refroidisseur", "tiroirElectro"]);
const PROF_DEFAUT: Record<string, number> = { armoireBas: COIN.profondeurBas, armoireHaut: COIN.profondeurHaut };

/**
 * Coins où deux rangées d'armoires (bas ou hauts) se rencontrent SANS module de coin. Un coin est « mal résolu » si la
 * rangée de `murCoin` commence à moins de 3 po de la face de celle de `mur` : les poignées se cognent et la première
 * porte bute sur la rangée voisine (panneau de remplissage de 3 po requis), ou si les deux se chevauchent.
 */
export function detecterCoins(murs: Mur[], modules: ModuleMural[], coins: { mur: string; murCoin: string; niveau: NiveauCoin }[] = [], tousJusqua = 0): CoinDetecte[] {
  const out: CoinDetecte[] = [];
  const dejaFaits = new Set(coins.flatMap((c) => [`${c.mur}|${c.murCoin}|${c.niveau}`, `${c.murCoin}|${c.mur}|${c.niveau}`]));
  for (const niveau of NIVEAUX_COIN) {
    const types = niveau === "bas" ? BAS : HAUTS;
    const mods = modules.filter((m) => types.has(m.type) && typeof m.mur === "string" && typeof m.de === "number" && typeof m.a === "number");
    for (let i = 0; i < murs.length; i++) {
      for (let j = 0; j < murs.length; j++) {
        if (i === j) continue;
        const ma = murs[i], mb = murs[j];
        if (dejaFaits.has(`${ma.id}|${mb.id}|${niveau}`)) continue;
        let f: CadreCoin;
        try { f = cadreCoin(ma, mb); } catch { continue; }
        // le coin doit être au bout des deux murs (pas un mur qui passe)
        const auBout = (m: Mur) => Math.min(dist(m.de, f.c), dist(m.a, f.c)) < 8;
        if (!auBout(ma) || !auBout(mb)) continue;
        const etendue = (m: ModuleMural, mur: Mur) => {
          const x0 = distanceAuCoin(mur, f, m.de!), x1 = distanceAuCoin(mur, f, m.a!);
          return [Math.min(x0, x1), Math.max(x0, x1)] as const;
        };
        const sur = (mur: Mur) => mods.filter((m) => m.mur === mur.id).map((m) => ({ m, e: etendue(m, mur) })).sort((x, y) => x.e[0] - y.e[0]);
        const A = sur(ma)[0], B = sur(mb)[0];
        if (!A || !B) continue;
        const pA = A.m.profondeur ?? PROF_DEFAUT[A.m.type], pB = B.m.profondeur ?? PROF_DEFAUT[B.m.type];
        // A va jusqu'au coin (dans sa profondeur), B commence près de la face de A
        if (A.e[0] > 1 || B.e[0] > pA + 12) continue;
        if (B.e[0] < 1 && A.e[0] < 1 && i > j) continue; // chevauchement : signalé une fois
        const ecart = B.e[0] - pA;
        let probleme: string | null = null;
        const nom = (m: ModuleMural) => `« ${m.id ?? m.type} »`;
        if (B.e[0] < pA - 0.5) probleme = `${nom(A.m)} et ${nom(B.m)} se rencontrent dans le coin « ${ma.id} » / « ${mb.id} » et se chevauchent : poser une armoire de coin (opération coin.poser).`;
        else if (ecart < COIN.remplissage - 0.01) probleme = `Coin « ${ma.id} » / « ${mb.id} » (${niveau === "bas" ? "bas" : "hauts"}) : ${nom(B.m)} touche la face de ${nom(A.m)} sans remplissage ; les poignées se cognent et la porte bute sur la rangée voisine. Il faut un panneau de remplissage de ${COIN.remplissage} po ou une armoire de coin (coin.poser).`;
        else if (!(tousJusqua > 0 && ecart <= tousJusqua)) continue;
        const propose: TypeCoin = niveau === "bas" ? (Math.min(pA, pB) >= COIN.profondeurCarrousel ? "carrousel" : "aveugle") : "diagonale";
        out.push({ mur: ma.id, murCoin: mb.id, niveau, moduleA: A.m.id ?? A.m.type, moduleB: B.m.id ?? B.m.type, ecartB: round3(B.e[0]), profondeurA: pA, profondeurB: pB, probleme, propose });
      }
    }
  }
  return out;
}

/** Distance au coin (le long du mur) d'une position `s` mesurée depuis le début du mur. */
export function distanceAuCoin(mur: Mur, f: CadreCoin, s: number): number {
  const u = unit(mur);
  const p: Point = [mur.de[0] + u[0] * s, mur.de[1] + u[1] * s];
  // axe du repère qui longe CE mur (ux pour `mur`, uy pour `murCoin`)
  const ax = Math.abs(u[0] * f.ux[0] + u[1] * f.ux[1]) > 0.5 ? f.ux : f.uy;
  return (p[0] - f.c[0]) * ax[0] + (p[1] - f.c[1]) * ax[1];
}

/** Position `s` sur le mur (depuis `de`) d'une distance X au coin. */
export function surMurDepuisCoin(mur: Mur, f: CadreCoin, X: number): number {
  return round3(positionSurMur(mur, f, X));
}

// ------------------------------------------------------------------ pose automatique (opération coin.poser)

type Obj = Record<string, unknown>;
export interface OptionsPoseCoin { mur?: string; murCoin?: string; niveau?: NiveauCoin; coin?: TypeCoin; id?: string }

/**
 * Pose une armoire de coin là où deux rangées se rencontrent (détectées par detecterCoins, avec ou sans problème) :
 * raccourcit (ou retire) les armoires des deux rangées pour laisser l'emprise du coin, puis ajoute le module
 * « armoireCoin » à côté de l'armoire du mur principal. Type : `coin`, sinon proposé (carrousel si les bas ont 24 po
 * de profondeur, sinon aveugle ; diagonale en haut). Modifie `s` (copie de travail) ; renvoie le résumé.
 */
export function poserCoins(s: Obj & { murs: Mur[]; elementsFixes: Obj[]; zones: (Obj & { base?: Obj[]; variantes?: (Obj & { modules: Obj[]; murs?: Mur[] })[] })[] }, o: OptionsPoseCoin): string[] {
  const murs = [...s.murs, ...s.zones.flatMap((z) => (z.variantes ?? []).flatMap((v) => v.murs ?? []))];
  const listes: Obj[][] = [s.elementsFixes, ...s.zones.flatMap((z) => [z.base ?? [], ...(z.variantes ?? []).map((v) => v.modules)])];
  const tous = listes.flat() as unknown as ModuleMural[];
  const existants = (tous as unknown as ModuleCoin[]).filter((m) => m.type === "armoireCoin").map((m) => ({ mur: m.mur, murCoin: m.murCoin, niveau: niveauDe(m) }));
  // tous les coins où deux rangées se rencontrent (pas seulement les mal résolus)
  const detectes = detecterCoinsTous(murs, tous, existants)
    .filter((d) => (!o.niveau || d.niveau === o.niveau) && (!o.mur || d.mur === o.mur || d.murCoin === o.mur) && (!o.murCoin || d.murCoin === o.murCoin || d.mur === o.murCoin));
  // pose explicite (mur, murCoin et niveau donnés) dans un coin où une seule rangée arrive, ou aucune : on pose quand même
  if (!detectes.length && o.mur && o.murCoin && o.niveau) {
    const ma = murs.find((m) => m.id === o.mur), mb = murs.find((m) => m.id === o.murCoin);
    if (ma && mb) {
      const f = cadreCoin(ma, mb);
      const rangee = o.niveau === "bas" ? BAS : HAUTS;
      const pres = (mur: Mur) => tous.filter((m) => m.mur === mur.id && rangee.has(m.type) && typeof m.de === "number" && typeof m.a === "number")
        .map((m) => ({ m, x: Math.min(distanceAuCoin(mur, f, m.de!), distanceAuCoin(mur, f, m.a!)) })).sort((p, q) => p.x - q.x)[0];
      const A = pres(ma), B = pres(mb);
      const D = A?.m.profondeur ?? PROF_DEFAUT[o.niveau === "bas" ? "armoireBas" : "armoireHaut"];
      const propose: TypeCoin = o.niveau === "bas" ? (D >= COIN.profondeurCarrousel ? "carrousel" : "aveugle") : "diagonale";
      detectes.push({ mur: ma.id, murCoin: mb.id, niveau: o.niveau, moduleA: A ? A.m.id ?? A.m.type : "rien", moduleB: B ? B.m.id ?? B.m.type : "rien", ecartB: round3(B?.x ?? 0), profondeurA: D, profondeurB: B?.m.profondeur ?? D, probleme: null, propose });
    }
  }
  if (!detectes.length) throw new ErreurScene("Aucun coin à résoudre : il faut deux armoires (bas ou hauts) qui se rencontrent dans le coin de deux murs (ou donner mur, murCoin et niveau pour poser le coin quand même).");
  const resume: string[] = [];
  const parMur = new Map(murs.map((m) => [m.id, m]));
  for (const d of detectes) {
    const ma = parMur.get(d.mur)!, mb = parMur.get(d.murCoin)!;
    const f = cadreCoin(ma, mb);
    const niveau = d.niveau;
    const D = d.profondeurA;
    const rangee = niveau === "bas" ? BAS : HAUTS;
    // obstacle (colonne, frigo, électro…) près du coin sur l'autre mur, dans une variante ou ailleurs : pas d'emprise en L
    const obstacle = (L: number) => listes.flat().some((m) => {
      const x = m as unknown as ModuleMural;
      if (x.mur !== mb.id || typeof x.de !== "number" || typeof x.a !== "number" || rangee.has(x.type) || !OBSTACLES.has(x.type)) return false;
      return Math.min(distanceAuCoin(mb, f, x.de), distanceAuCoin(mb, f, x.a)) < L - 0.5;
    });
    let type: TypeCoin = o.coin ?? d.propose;
    if (!o.coin && type !== "aveugle" && obstacle(longueursDefaut(type, niveau, D).LB)) type = "aveugle";
    if (o.coin && type !== "aveugle" && obstacle(longueursDefaut(type, niveau, D).LB)) throw new ErreurScene(`« ${NOMS_COIN[type]} » : un électro, une colonne ou un évier occupe déjà le coin sur « ${mb.id} » (il faut ${longueursDefaut(type, niveau, D).LB} po libres depuis le coin).`);
    if (!TYPES_PAR_NIVEAU[niveau].includes(type)) throw new ErreurScene(`« ${NOMS_COIN[type]} » ne se fait pas ${niveau === "bas" ? "en bas" : "en haut"}.`);
    const electroAuBout = (mur: Mur, L: number) => listes.flat().some((m) => {
      const x = m as unknown as ModuleMural;
      if (x.mur !== mur.id || typeof x.de !== "number" || typeof x.a !== "number" || !ELECTROS_VOISINS.has(x.type)) return false;
      return Math.abs(Math.min(distanceAuCoin(mur, f, x.de), distanceAuCoin(mur, f, x.a)) - L) < 1;
    });
    const def = longueursDefaut(type, niveau, D);
    let LA = def.LA, LB = type === "aveugle" ? D : def.LB;
    // haut : même bas et même hauteur que l'armoire du haut du mur principal (« plafond » compris), lue AVANT l'ajustement
    const voisin = listes.flat().find((m) => (m as unknown as ModuleMural).id === d.moduleA && (m as unknown as ModuleMural).mur === d.mur) as (Obj & { hauteur?: unknown; z?: unknown }) | undefined;
    // bas collé à un électro (cuisinière, lave-vaisselle, frigo) : la jambe raccourcit de 3 po et un remplissage les sépare
    const electroA = niveau === "bas" ? electroAuBout(ma, LA) : null, electroB = niveau === "bas" && type !== "aveugle" ? electroAuBout(mb, LB) : null;
    const remplissages: { mur: Mur; X0: number; X1: number }[] = [];
    if (electroB && LB - COIN.remplissage >= (type === "carrousel" ? COIN.carrouselMin : D + 8)) { LB -= COIN.remplissage; remplissages.push({ mur: mb, X0: LB, X1: LB + COIN.remplissage }); }
    if (electroA && LA - COIN.remplissage >= (type === "aveugle" ? COIN.aveugleMin : type === "carrousel" ? COIN.carrouselMin : D + 8)) { LA -= COIN.remplissage; remplissages.push({ mur: ma, X0: LA, X1: LA + COIN.remplissage }); }
    // raccourcir (ou retirer) les armoires de la rangée dans l'emprise du coin, partout où elles reviennent (variantes)
    const ajuster = (mur: Mur, debut: number) => {
      for (const l of listes) {
        for (let k = l.length - 1; k >= 0; k--) {
          const m = l[k] as unknown as ModuleMural;
          if (m.mur !== mur.id || !rangee.has(m.type) || typeof m.de !== "number" || typeof m.a !== "number") continue;
          const x0 = distanceAuCoin(mur, f, m.de), x1 = distanceAuCoin(mur, f, m.a);
          const pres = Math.min(x0, x1), loin = Math.max(x0, x1);
          if (pres >= debut - 0.01) continue;
          if (loin - debut < 6) { l.splice(k, 1); continue; }
          const s0 = surMurDepuisCoin(mur, f, debut), s1 = surMurDepuisCoin(mur, f, loin);
          l[k] = { ...l[k], de: Math.min(s0, s1), a: Math.max(s0, s1) };
        }
      }
    };
    ajuster(ma, LA);
    ajuster(mb, LB);
    const id = o.id && detectes.length === 1 ? o.id : `coin-${niveau}-${d.mur}-${d.murCoin}`.replace(/^coin-(bas|haut)-m-/, "coin-$1-");
    const mod: ModuleCoin = {
      type: "armoireCoin", id, mur: d.mur, murCoin: d.murCoin, niveau, coin: type,
      ...(Math.abs(D - (niveau === "bas" ? COIN.profondeurBas : COIN.profondeurHaut)) > 0.01 ? { profondeur: D } : {}),
      ...(Math.abs(LA - def.LA) > 0.01 ? { longueur: LA } : {}),
      ...(type !== "aveugle" && Math.abs(LB - def.LB) > 0.01 ? { longueurCoin: LB } : {}),
      ...(niveau === "haut" && voisin && voisin.hauteur !== undefined ? { hauteur: voisin.hauteur as number | "plafond" } : {}),
      ...(niveau === "haut" && voisin && typeof voisin.z === "number" ? { z: voisin.z } : {}),
    };
    // à côté de l'armoire du mur principal (même liste), sinon dans les éléments fixes
    const ou = listes.find((l) => l.some((m) => (m as unknown as ModuleMural).mur === d.mur && ((m as unknown as ModuleMural).id ?? (m as unknown as ModuleMural).type) !== id && ["armoireBas", "armoireHaut"].includes(String((m as unknown as ModuleMural).type)))) ?? s.elementsFixes;
    if (listes.flat().some((m) => (m as unknown as ModuleMural).id === id)) throw new ErreurScene(`L'id « ${id} » existe déjà.`);
    ou.push(mod as unknown as Obj);
    remplissages.forEach((r, k) => {
      const s0 = surMurDepuisCoin(r.mur, f, r.X0), s1 = surMurDepuisCoin(r.mur, f, r.X1);
      ou.push({ type: "armoireBas", id: `${id}-remplissage${k ? "-2" : ""}`, mur: r.mur.id, de: Math.min(s0, s1), a: Math.max(s0, s1), sansPortes: true });
    });
    resume.push(`Armoire de coin « ${id} » (${NOMS_COIN[type].toLowerCase()}, ${niveau}) posée entre « ${d.mur} » et « ${d.murCoin} » ; « ${d.moduleA} » et « ${d.moduleB} » ajustées`);
  }
  return resume;
}

/** Comme detecterCoins, mais garde aussi les coins déjà corrects (remplissage suffisant) : pour la pose. */
function detecterCoinsTous(murs: Mur[], modules: ModuleMural[], coins: { mur: string; murCoin: string; niveau: NiveauCoin }[]): CoinDetecte[] {
  const mal = detecterCoins(murs, modules, coins);
  // remplissage déjà là : on accepte aussi un écart jusqu'à 12 po
  const bien = detecterCoins(murs, modules.map((m) => m), coins, 12).filter((d) => !mal.some((x) => x.mur === d.mur && x.murCoin === d.murCoin && x.niveau === d.niveau));
  return [...mal, ...bien];
}

function round3(n: number): number { return Math.round(n * 1000) / 1000; }
function fr(n: number): string { return (Math.round(n * 10) / 10).toLocaleString("fr-CA"); }
export { fr as nombreCoin, EPS as EPS_COIN };
