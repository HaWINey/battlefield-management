/**
 * Salle de bain (C7) → boîtes : douche en céramique (murs carrelés pleine hauteur, muret où la pièce n'a pas de mur,
 * plancher de douche, seuil, drain, niches, banc, robinetterie, porte vitrée), bain encastré ou autoportant, vanité-meuble
 * (caisson aux portes des armoires, comptoir, vasques, robinets, miroir, luminaire), toilette au plancher ou suspendue,
 * accessoires. Module PUR.
 *
 * Repère local du module (build/repere.ts) : s le long (0 → L), t de l'arrière (mur, t = 0) vers l'avant (t = D), z en
 * hauteur. Douche : le côté ouvert est l'avant (`face`), les trois autres côtés sont carrelés jusqu'au plafond.
 *
 * Les QUANTITÉS (métré, devis du carreleur) viennent des mêmes calculs (`plansDouche`, `plansBain`) que le dessin.
 */

import type { Mur, Point } from "../scene/schema";
import type { ChoixSdb } from "../scene/salle-de-bain";
import { estDrainLineaire } from "../scene/salle-de-bain-liste";
import { pointLocal, soustraireRect, type Repere } from "./repere";
import type { Boite } from "./types";
import { bonde } from "./evier";

export type Reste = Omit<Boite, "x" | "y" | "z" | "w" | "d" | "h">;
export type Fabrique = (s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, reste: Reste) => void;

/** Épaisseur du carrelage (et de la membrane) sur un mur ; d'un mur qui reçoit des niches ; d'un muret. */
export const EP_CARRELAGE = 0.5;
export const EP_NICHE = 4;
export const EP_MURET = 3.5;
/** Seuil : largeur et hauteur (po) ; vitre : hauteur (po). */
export const SEUIL = { largeur: 4, hauteur: 4.5 } as const;
export const HAUTEUR_VITRE = 76;
/** Niche : largeur maximale et hauteur (po), espace entre deux niches. */
export const NICHE = { largeur: 24, hauteur: 12, entre: 4 } as const;
/** Banc : profondeur, hauteur (po). */
export const BANC = { profondeur: 15, hauteur: 18, coin: 16 } as const;
/** Bain : hauteur (po). */
export const BAIN = { hauteur: 20, autoportant: 22 } as const;

/** Côtés fermés de l'emprise (arrière, gauche, droite) : un mur de la pièce les longe-t-il ? */
export interface CotesMurs { fond: boolean; gauche: boolean; droite: boolean }

/** Le segment (local) p0 → p1 longe-t-il un mur de la pièce (côté pièce, à 3 po près) ? */
function longeUnMur(r: Pick<Repere, "o" | "u" | "n">, murs: Map<string, Mur>, a: [number, number], b: [number, number]): boolean {
  const p0 = pointLocal(r, a[0], a[1]), p1 = pointLocal(r, b[0], b[1]);
  for (const m of murs.values()) {
    const dx = m.a[0] - m.de[0], dy = m.a[1] - m.de[1], L = Math.hypot(dx, dy);
    if (L < 1) continue;
    const u: Point = [dx / L, dy / L], n: Point = [-u[1], u[0]];
    const loc = (p: Point) => ({ s: (p[0] - m.de[0]) * u[0] + (p[1] - m.de[1]) * u[1], t: (p[0] - m.de[0]) * n[0] + (p[1] - m.de[1]) * n[1] });
    const q0 = loc(p0), q1 = loc(p1);
    if (Math.abs(q0.t) > 3 || Math.abs(q1.t) > 3) continue;
    const s0 = Math.min(q0.s, q1.s), s1 = Math.max(q0.s, q1.s);
    if (Math.min(s1, L) - Math.max(s0, 0) >= (s1 - s0) * 0.6) return true;
  }
  return false;
}

export function cotesContreMurs(r: Repere, murs: Map<string, Mur>): CotesMurs {
  return {
    fond: longeUnMur(r, murs, [0, 0], [r.L, 0]),
    gauche: longeUnMur(r, murs, [0, 0], [0, r.D]),
    droite: longeUnMur(r, murs, [r.L, 0], [r.L, r.D]),
  };
}

// ------------------------------------------------------------------ douche

export interface Niche { s0: number; s1: number; z0: number; z1: number }

/** Plan d'une douche : tout ce qui se dessine et se mesure. */
export interface PlanDouche {
  L: number; D: number; P: number;
  /** Bas des murs carrelés (dessus du plancher de douche). */
  zSol: number;
  /** Épaisseur du carrelage du fond (4 po s'il y a des niches). */
  eFond: number;
  seuil: boolean;
  niches: Niche[];
  banc: { s0: number; s1: number; t0: number; t1: number; z0: number; z1: number } | null;
  murets: CotesMurs;
  /** Surfaces (po²) et longueurs (po) pour le métré. */
  aireMurs: number;
  airePlancher: number;
  bordure: number;
  longueurDrain: number;
}

export function plansDouche(L: number, D: number, P: number, murs: CotesMurs, sdb: ChoixSdb): PlanDouche {
  const seuil = sdb.entree !== "sansSeuil";
  const zSol = seuil ? 0.6 : 0.3;
  const n = sdb.niche === "deux" ? 2 : sdb.niche === "une" ? 1 : 0;
  const eFond = n ? EP_NICHE : EP_CARRELAGE;
  const wN = Math.min(NICHE.largeur, L - 2 * EP_CARRELAGE - 8);
  const niches: Niche[] = [];
  for (let i = 0; i < n && wN > 6; i++) {
    const z0 = sdb.hauteurNiche + i * (NICHE.hauteur + NICHE.entre);
    if (z0 + NICHE.hauteur < P - 2) niches.push({ s0: L / 2 - wN / 2, s1: L / 2 + wN / 2, z0, z1: z0 + NICHE.hauteur });
  }
  const avant = D - (seuil ? SEUIL.largeur : 0);
  let banc: PlanDouche["banc"] = null;
  if (sdb.banc === "coin") banc = { s0: L - EP_CARRELAGE - BANC.coin, s1: L - EP_CARRELAGE, t0: eFond, t1: Math.min(avant - 2, eFond + BANC.coin), z0: 0, z1: BANC.hauteur };
  else if (sdb.banc === "encastre" || sdb.banc === "flottant") {
    banc = { s0: L - EP_CARRELAGE - BANC.profondeur, s1: L - EP_CARRELAGE, t0: eFond, t1: Math.max(eFond + 12, avant - 4), z0: sdb.banc === "flottant" ? BANC.hauteur - 3.5 : 0, z1: BANC.hauteur };
  }
  const H = P - zSol;
  // murs carrelés : fond (moins les niches, plus leur intérieur), côtés, seuil, banc
  let aireMurs = L * H + 2 * (D - eFond) * H;
  for (const nn of niches) {
    const w = nn.s1 - nn.s0, h = nn.z1 - nn.z0;
    aireMurs += 2 * (w + h) * (eFond - 0.5);
  }
  if (seuil) aireMurs += L * (SEUIL.largeur + 2 * SEUIL.hauteur);
  if (banc) {
    const lb = banc.t1 - banc.t0, pb = banc.s1 - banc.s0, hb = banc.z1 - banc.z0;
    aireMurs += lb * pb + lb * hb + (sdb.banc === "flottant" ? lb * pb : pb * hb);
  }
  let airePlancher = L * D - (seuil ? L * SEUIL.largeur : 0);
  if (banc && banc.z0 < 1) airePlancher -= (banc.s1 - banc.s0) * (banc.t1 - banc.t0);
  const bordure = 2 * H + niches.reduce((s, nn) => s + 2 * (nn.s1 - nn.s0 + nn.z1 - nn.z0), 0) + (banc ? banc.t1 - banc.t0 : 0) + (seuil ? L : 0);
  return {
    L, D, P, zSol, eFond, seuil, niches, banc,
    murets: { fond: !murs.fond, gauche: !murs.gauche, droite: !murs.droite },
    aireMurs, airePlancher: Math.max(0, airePlancher), bordure, longueurDrain: estDrainLineaire(sdb.drain) ? Math.max(12, L - 6) : 0,
  };
}

/** Axe du plan qui sort du mur (miroir rond : cylindre d'axe perpendiculaire au mur). */
const axeNormal = (r: Pick<Repere, "n">): "x" | "y" => (Math.abs(r.n[0]) > 0.5 ? "x" : "y");

/** Pommeau, mitigeur et bras de douche sur la face intérieure du côté gauche (s = sx). */
function robinetterieDouche(B: Fabrique, sx: number, tc: number, sdb: ChoixSdb, bec = false): void {
  const m = sdb.metal;
  B(sx, sx + 0.3, tc - 3, tc + 3, 44, 50, { k: "boite", m });
  B(sx + 0.3, sx + 2.8, tc - 0.5, tc + 0.5, 46.5, 47.5, { k: "boite", m });
  B(sx, sx + 8, tc - 0.4, tc + 0.4, 79, 79.8, { k: "boite", m });
  B(sx + 5, sx + 13, tc - 4, tc + 4, 77.6, 78.6, { k: "boite", m, forme: "cylindre", axe: "z" });
  if (bec) B(sx, sx + 6, tc - 0.7, tc + 0.7, 23, 24.4, { k: "boite", m });
}

export function boitesDouche(B: Fabrique, r: Repere, murs: Map<string, Mur>, P: number, sdb: ChoixSdb): PlanDouche {
  const { L, D } = r;
  const pl = plansDouche(L, D, P, cotesContreMurs(r, murs), sdb);
  const { zSol, eFond } = pl;
  const cer = { k: "boite" as const, m: "ceramiqueDouche" as const };
  // murets (côtés sans mur de la pièce) : peints dehors, carrelés dedans
  const mg = pl.murets.gauche ? EP_MURET : 0, md = pl.murets.droite ? EP_MURET : 0;
  if (pl.murets.fond) B(-mg, L + md, -EP_MURET, 0, 0, P, { k: "boite", m: "murs" });
  if (pl.murets.gauche) B(-EP_MURET, 0, 0, D, 0, P, { k: "boite", m: "murs" });
  if (pl.murets.droite) B(L, L + EP_MURET, 0, D, 0, P, { k: "boite", m: "murs" });
  // plancher de douche et seuil
  B(0, L, 0, D, 0, zSol, { k: "boite", m: "plancherDouche" });
  if (pl.seuil) B(0, L, D - SEUIL.largeur, D, 0, SEUIL.hauteur, cer);
  // fond carrelé, découpé aux niches
  const trous = pl.niches.map((n) => ({ a0: n.s0, a1: n.s1, b0: n.z0, b1: n.z1 }));
  for (const q of soustraireRect({ a0: 0, a1: L, b0: zSol, b1: P }, trous)) B(q.a0, q.a1, 0, eFond, q.b0, q.b1, cer);
  const contraste = sdb.carrelageNiche === "contraste";
  for (const n of pl.niches) {
    const mN = contraste ? "plancherDouche" as const : "ceramiqueDouche" as const;
    B(n.s0, n.s1, 0, 0.5, n.z0, n.z1, { k: "boite", m: mN });
    if (contraste) {
      B(n.s0, n.s1, 0.5, eFond, n.z0, n.z0 + 0.3, { k: "boite", m: mN });
      B(n.s0, n.s1, 0.5, eFond, n.z1 - 0.3, n.z1, { k: "boite", m: mN });
      B(n.s0, n.s0 + 0.3, 0.5, eFond, n.z0, n.z1, { k: "boite", m: mN });
      B(n.s1 - 0.3, n.s1, 0.5, eFond, n.z0, n.z1, { k: "boite", m: mN });
    }
  }
  // côtés carrelés
  B(0, EP_CARRELAGE, eFond, D, zSol, P, cer);
  B(L - EP_CARRELAGE, L, eFond, D, zSol, P, cer);
  // banc
  if (pl.banc) {
    const b = pl.banc;
    B(b.s0, b.s1, b.t0, b.t1, Math.max(b.z0, zSol), b.z1, cer);
  }
  // drain
  const m = sdb.metal;
  const avant = D - (pl.seuil ? SEUIL.largeur : 0);
  const finBanc = pl.banc && pl.banc.z0 < 1 ? pl.banc.s0 - 1 : L - 3;
  if (sdb.drain === "lineaire") B(3, Math.max(6, finBanc), eFond + 1, eFond + 3.5, zSol, zSol + 0.06, { k: "boite", m });
  else if (sdb.drain === "lineaireEntree") B(3, L - 3, avant - 3.5, avant - 1, zSol, zSol + 0.06, { k: "boite", m });
  else {
    const sc = (pl.banc && pl.banc.z0 < 1 ? pl.banc.s0 : L) / 2, tc = (eFond + avant) / 2;
    B(sc - 2, sc + 2, tc - 2, tc + 2, zSol, zSol + 0.06, { k: "boite", m });
  }
  robinetterieDouche(B, EP_CARRELAGE, (eFond + D) / 2, sdb);
  // porte (côté ouvert)
  const zb = pl.seuil ? SEUIL.hauteur : zSol, zh = zb + HAUTEUR_VITRE;
  const s0 = EP_CARRELAGE, s1 = L - EP_CARRELAGE, larg = s1 - s0;
  const verre = { k: "boite" as const, m: "verrePorte" as const };
  if (sdb.porte === "battante") {
    const wp = larg >= 44 ? 28 : larg;
    if (larg - wp > 0.5) {
      B(s0, s1 - wp, D - 0.6, D - 0.2, zb, zh, verre);
      B(s0, s1 - wp, D - 0.8, D, zb, zb + 0.6, { k: "boite", m });
    }
    B(s1 - wp + 0.2, s1, D - 0.6, D - 0.2, zb + 0.3, zh, verre);
    B(s1 - wp + 2.5, s1 - wp + 3.2, D - 0.2, D + 1.6, zb + 32, zb + 50, { k: "boite", m });
    for (const zc of [zb + 10, zh - 12]) B(s1 - 0.8, s1, D - 0.9, D + 0.1, zc, zc + 3, { k: "boite", m });
  } else if (sdb.porte === "coulissante") {
    const mi = (s0 + s1) / 2;
    B(s0, mi + 1.5, D - 1.4, D - 1.0, zb + 0.5, zh, verre);
    B(mi - 1.5, s1, D - 0.6, D - 0.2, zb + 0.5, zh, verre);
    B(s0, s1, D - 1.6, D, zh + 0.2, zh + 1.6, { k: "boite", m });
    B(mi - 4, mi - 3.3, D - 2.8, D - 1.4, zb + 32, zb + 48, { k: "boite", m });
    B(mi + 3.3, mi + 4, D - 0.2, D + 1.2, zb + 32, zb + 48, { k: "boite", m });
  } else if (sdb.porte === "vitreFixe") {
    const w = Math.max(24, larg * 0.55);
    B(s0, s0 + w, D - 0.6, D - 0.2, zb, zh, verre);
    B(s0, s0 + w, D - 0.8, D, zb, zb + 0.6, { k: "boite", m });
    B(s0 + w - 1.2, s0 + w - 0.5, eFond, D - 0.6, zh - 1.2, zh - 0.5, { k: "boite", m });
  }
  return pl;
}

// ------------------------------------------------------------------ bain

export interface PlanBain { encastre: boolean; aireMurs: number; bordure: number; murets: CotesMurs }

export function plansBain(L: number, D: number, P: number, murs: CotesMurs, sdb: ChoixSdb): PlanBain {
  const encastre = sdb.bain !== "autoportant";
  const H = P - BAIN.hauteur;
  return {
    encastre,
    aireMurs: encastre ? L * H + 2 * D * H : 0,
    bordure: encastre ? 2 * H : 0,
    murets: encastre ? { fond: !murs.fond, gauche: !murs.gauche, droite: !murs.droite } : { fond: false, gauche: false, droite: false },
  };
}

export function boitesBain(B: Fabrique, r: Repere, murs: Map<string, Mur>, P: number, sdb: ChoixSdb): PlanBain {
  const { L, D } = r;
  const pl = plansBain(L, D, P, cotesContreMurs(r, murs), sdb);
  const blanc = { k: "boite" as const, m: "blanc" as const };
  const m = sdb.metal;
  if (pl.encastre) {
    const mg = pl.murets.gauche ? EP_MURET : 0, md = pl.murets.droite ? EP_MURET : 0;
    if (pl.murets.fond) B(-mg, L + md, -EP_MURET, 0, 0, P, { k: "boite", m: "murs" });
    if (pl.murets.gauche) B(-EP_MURET, 0, 0, D, 0, P, { k: "boite", m: "murs" });
    if (pl.murets.droite) B(L, L + EP_MURET, 0, D, 0, P, { k: "boite", m: "murs" });
    const h = BAIN.hauteur;
    B(0, L, 0, D, 0, h - 5, blanc);
    B(0, L, 0, 3, h - 5, h, blanc);
    B(0, L, D - 3, D, h - 5, h, blanc);
    B(0, 3, 3, D - 3, h - 5, h, blanc);
    B(L - 3, L, 3, D - 3, h - 5, h, blanc);
    // murs carrelés au-dessus du bain (bain-douche)
    const cer = { k: "boite" as const, m: "ceramiqueDouche" as const };
    B(0, L, 0, EP_CARRELAGE, h, P, cer);
    B(0, EP_CARRELAGE, EP_CARRELAGE, D, h, P, cer);
    B(L - EP_CARRELAGE, L, EP_CARRELAGE, D, h, P, cer);
    robinetterieDouche(B, EP_CARRELAGE, D / 2, sdb, true);
    bonde(B, 9, D / 2, h - 5, m, 1.3, "clapet");
  } else {
    // autoportant : ovale (deux bouts ronds), dégagé des murs, robinet sur pied
    const s0 = 4, s1 = L - 6, t0 = 3, t1 = D - 3, W = t1 - t0, h = BAIN.autoportant;
    if (s1 - s0 > W) B(s0 + W / 2, s1 - W / 2, t0, t1, 0, h, blanc);
    for (const sx of [s0, s1 - W]) B(sx, sx + W, t0, t1, 0, h, { ...blanc, forme: "cylindre", axe: "z" });
    const int = { k: "boite" as const, m: "ceramique" as const };
    if (s1 - s0 > W) B(s0 + W / 2, s1 - W / 2, t0 + 2.5, t1 - 2.5, h, h + 0.05, int);
    for (const sx of [s0 + 2.5, s1 - W + 2.5]) B(sx, sx + W - 5, t0 + 2.5, t1 - 2.5, h, h + 0.05, { ...int, forme: "cylindre", axe: "z" });
    const tc = D / 2;
    bonde(B, (s0 + s1) / 2, tc, h + 0.07, m, 1.3, "clapet");
    B(L - 4, L - 2.6, tc - 0.7, tc + 0.7, 0, 36, { k: "boite", m });
    B(L - 12, L - 2.6, tc - 0.6, tc + 0.6, 34.6, 36, { k: "boite", m });
    B(L - 12, L - 11, tc - 0.6, tc + 0.6, 31, 34.6, { k: "boite", m });
  }
  return pl;
}

// ------------------------------------------------------------------ vanité

/** Dessus de la vanité (po) : caisson de 32 po + comptoir de 1 ½ po. */
export const VANITE = { caisson: 32, comptoir: 1.5 } as const;

export function boitesVanite(B: Fabrique, r: Repere, sdb: ChoixSdb, z: number, materiau: Boite["m"]): void {
  const { L, D, face } = r;
  const n = sdb.typeVanite === "double" ? 2 : 1;
  const H = VANITE.caisson, top = z + H + VANITE.comptoir;
  const portes = L < 26 ? 1 : n === 2 ? (L >= 66 ? 4 : 2) : 2;
  B(0, L, 0, D, z, z + H, { k: "caisson", m: materiau, face, portes });
  B(0, L, 0, D + 0.5, z + H, top, { k: "comptoir", m: sdb.vasque === "integree" ? "blanc" : "comptoir" });
  const centres = n === 2 ? [L / 4, (3 * L) / 4] : [L / 2];
  const tc = D / 2 + 1;
  const m = sdb.metal;
  const cyl = { forme: "cylindre" as const, axe: "z" as const };
  for (const c of centres) {
    let hautRobinet = top + 8, fondVasque = top + 0.05;
    if (sdb.vasque === "posee") {
      B(c - 8, c + 8, tc - 6.5, tc + 6.5, top, top + 5, { k: "boite", m: "blanc", ...cyl });
      B(c - 7, c + 7, tc - 5.5, tc + 5.5, top + 5, top + 5.05, { k: "boite", m: "ceramique", ...cyl });
      hautRobinet = top + 12;
      fondVasque = top + 5.05;
    } else if (sdb.vasque === "integree") {
      B(c - 9, c + 9, tc - 6, tc + 6, top, top + 0.05, { k: "boite", m: "ceramique" });
    } else {
      B(c - 8.5, c + 8.5, tc - 6.5, tc + 6.5, top, top + 0.05, { k: "boite", m: "ceramique", ...cyl });
    }
    // bonde au fini de la robinetterie (sur le fond de la vasque ; posée : au fond de la cuvette)
    bonde(B, c, tc, fondVasque, m, 0.85, "clapet");
    // robinet : colonne, bec, manette
    B(c - 0.6, c + 0.6, 1.8, 3, top, hautRobinet, { k: "boite", m });
    B(c - 0.5, c + 0.5, 1.8, 7, hautRobinet - 1.2, hautRobinet, { k: "boite", m });
    B(c + 2.4, c + 3.1, 1.8, 4, top, top + 2.5, { k: "boite", m });
  }
  // miroir (au mur, au-dessus du comptoir) et luminaire : posés au mur
  const BV = B;
  B = (s0, s1, t0, t1, z0, z1, reste) => BV(s0, s1, t0, t1, z0, z1, { ...reste, auMur: true });
  const bas = top + 6;
  let hautMiroir = bas + 32;
  const etendues: [number, number][] = [];
  // appliques de chaque côté : miroirs plus étroits pour leur laisser la place
  const app = sdb.luminaire === "appliques" ? 16 : 0;
  if (sdb.miroir === "rond") {
    const d = Math.min(26, L / n - 6 - app / 2);
    const zc = bas + d / 2 + 1;
    for (const c of centres) {
      B(c - d / 2 - 0.6, c + d / 2 + 0.6, 0, 0.6, zc - d / 2 - 0.6, zc + d / 2 + 0.6, { k: "boite", m, forme: "cylindre", axe: axeNormal(r) });
      B(c - d / 2, c + d / 2, 0.6, 0.8, zc - d / 2, zc + d / 2, { k: "boite", m: "miroir", forme: "cylindre", axe: axeNormal(r) });
      etendues.push([c - d / 2, c + d / 2]);
    }
    hautMiroir = zc + d / 2 + 0.6;
  } else if (sdb.miroir === "armoire") {
    const w = n === 2 ? Math.min(24, L / 2 - 6 - app / 2) : Math.min(30, L - 8 - app);
    for (const c of centres) {
      B(c - w / 2, c + w / 2, 0, 4.5, bas, bas + 28, { k: "boite", m: "blanc" });
      B(c - w / 2 + 0.3, c + w / 2 - 0.3, 4.5, 4.7, bas + 0.3, bas + 27.7, { k: "boite", m: "miroir" });
      if (w > 22) B(c - 0.1, c + 0.1, 4.7, 4.75, bas + 0.3, bas + 27.7, { k: "boite", m: "noir" });
      etendues.push([c - w / 2, c + w / 2]);
    }
    hautMiroir = bas + 28;
  } else {
    const w = n === 2 ? L - 8 - app : Math.min(L - 6 - app, 30);
    B(L / 2 - w / 2, L / 2 + w / 2, 0, 0.6, bas, bas + 32, { k: "boite", m });
    B(L / 2 - w / 2 + 0.6, L / 2 + w / 2 - 0.6, 0.6, 0.8, bas + 0.6, bas + 31.4, { k: "boite", m: "miroir" });
    etendues.push([L / 2 - w / 2, L / 2 + w / 2]);
  }
  // luminaire au-dessus du miroir (ou de chaque côté)
  const zt = hautMiroir;
  const lampe = { k: "boite" as const, m: "blanc" as const, lampe: true };
  if (sdb.luminaire === "appliques") {
    const xs = etendues.length === 1 ? [etendues[0][0] - 4, etendues[0][1] + 4]
      : [etendues[0][0] - 4, ...etendues.slice(1).map((e, i) => (etendues[i][1] + e[0]) / 2), etendues[etendues.length - 1][1] + 4];
    const zA = bas + 16;
    for (const x of xs) {
      if (x < 2 || x > L - 2) continue;
      B(x - 1.5, x + 1.5, 0, 0.5, zA - 2, zA + 3, { k: "boite", m });
      B(x - 0.3, x + 0.3, 0.5, 4, zA, zA + 0.8, { k: "boite", m });
      B(x - 2.5, x + 2.5, 2.5, 7.5, zA - 1, zA + 7, { ...lampe, forme: "cylindre", axe: "z" });
    }
  } else {
    const wl = n === 2 ? Math.min(L - 16, 48) : Math.min(L - 10, 24);
    if (sdb.luminaire === "globes") {
      B(L / 2 - wl / 2, L / 2 + wl / 2, 0, 1.2, zt + 4, zt + 5, { k: "boite", m });
      const k = n === 2 ? 4 : 3;
      for (let i = 0; i < k; i++) {
        const x = L / 2 - wl / 2 + 2.5 + (i * (wl - 5)) / (k - 1);
        B(x - 0.3, x + 0.3, 1.2, 4, zt + 4.2, zt + 4.8, { k: "boite", m });
        B(x - 2.5, x + 2.5, 2.5, 7.5, zt + 1, zt + 6, { ...lampe, forme: "cylindre", axe: "z" });
      }
    } else {
      B(L / 2 - wl / 2, L / 2 + wl / 2, 0, 4, zt + 3, zt + 5.5, { k: "boite", m });
      B(L / 2 - wl / 2 + 0.5, L / 2 + wl / 2 - 0.5, 0.5, 3.8, zt + 2.6, zt + 3, lampe);
    }
  }
}

// ------------------------------------------------------------------ toilette, accessoires

export function boitesToilette(B: Fabrique, r: Repere, sdb: ChoixSdb): void {
  const { L, D } = r;
  const blanc = { k: "boite" as const, m: "blanc" as const };
  const cyl = { forme: "cylindre" as const, axe: "z" as const };
  const m = sdb.metal;
  if (sdb.toilette === "suspendue") {
    // réservoir dans le mur : tablette (muret technique), plaque de chasse, cuvette suspendue
    B(-4, L + 4, 0, 8, 0, 42, { k: "boite", m: "murs" });
    B(L / 2 - 4.5, L / 2 + 4.5, 8, 8.25, 34, 40, { k: "boite", m });
    B(L / 2 - 5, L / 2 + 5, 8, 12, 11, 16, blanc);
    B(1.5, L - 1.5, 9, Math.min(D, 30), 11, 16, { ...blanc, ...cyl });
    B(1.5, L - 1.5, 9.5, Math.min(D, 30), 16, 17, { ...blanc, ...cyl });
    return;
  }
  const fond = Math.min(D, 28);
  B(1.5, L - 1.5, 0, 7.5, 15, 30, blanc);
  B(1, L - 1, 0, 8, 30, 31, blanc);
  B(L / 2 - 4, L / 2 + 4, 6, 18, 0, 8, blanc);
  B(1.5, L - 1.5, 6, fond, 7, 15, { ...blanc, ...cyl });
  B(1.5, L - 1.5, 7, fond, 15, 16, { ...blanc, ...cyl });
  B(1.5, 3, 7.5, 8.3, 27, 27.8, { k: "boite", m });
}

export function boitesAccessoires(BM: Fabrique, r: Repere, sdb: ChoixSdb): void {
  const { L } = r;
  const B: Fabrique = (s0, s1, t0, t1, z0, z1, reste) => BM(s0, s1, t0, t1, z0, z1, { ...reste, auMur: true });
  const m = sdb.metal;
  const barre = sdb.accessoires === "barre" || sdb.accessoires === "barreCrochets";
  const crochets = sdb.accessoires === "crochets" || sdb.accessoires === "barreCrochets";
  if (barre) {
    const wb = Math.min(24, L - 4), x0 = (crochets ? Math.min(L / 2, 2 + wb / 2) : L / 2) - wb / 2;
    B(x0, x0 + 0.8, 0, 3, 47, 49, { k: "boite", m });
    B(x0 + wb - 0.8, x0 + wb, 0, 3, 47, 49, { k: "boite", m });
    B(x0, x0 + wb, 2.2, 3, 47.6, 48.4, { k: "boite", m });
  }
  if (crochets) {
    const base = barre ? Math.min(L - 10, Math.min(24, L - 4) + 8) : L / 2 - 7;
    for (let i = 0; i < 3; i++) {
      const x = base + i * 7;
      if (x > L - 1) break;
      B(x - 0.5, x + 0.5, 0, 0.4, 63, 66, { k: "boite", m });
      B(x - 0.4, x + 0.4, 0.4, 2.5, 63.5, 64.3, { k: "boite", m });
      B(x - 0.4, x + 0.4, 2, 2.5, 64.3, 65.5, { k: "boite", m });
    }
  }
}
