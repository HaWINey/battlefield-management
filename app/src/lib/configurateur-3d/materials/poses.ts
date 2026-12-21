/**
 * Motifs de pose PARAMÉTRÉS (céramique, zellige, plancher de bois) : albédo + carte normale + carte de rugosité
 * générés au besoin dans des canvas, cohérents entre eux (joints creux, mats et plus foncés ; carreaux lustrés ;
 * zellige ondulé et irrégulier ; lattes de bois avec fil qui suit chaque lame).
 *
 * Paramètres : genre (ceramique | zellige | bois), format du carreau ou de la lame (« court x long » en pouces,
 * ex. « 3x6 », « 2.5x8 », « 24x24 » ; bois : « 6x48 » = largeur 6 po, longueur max. 48 po) et pose.
 * Les UV du moteur sont en pouces : chaque texture couvre `pouces` = [largeur, hauteur] de sa période.
 *
 * Albédo GRIS (la couleur du fini le teinte), luminance moyenne recalée (céramique ~0,93, zellige ~0,89, bois ~0,87,
 * comme les textures procédurales de textures.ts). Normale au format OpenGL (celui de three). Rugosité ABSOLUE pour une
 * rugosité de base (celle du fini) : à poser avec `roughness = 1`.
 *
 * Navigateur seulement (canvas). Cache par (genre, format, pose, qualité) ; rugosité : + base arrondie au 0,05.
 */

import * as THREE from "three";

import type { FormeSpeciale } from "./ceramique";
import { lireFormat, posePermise, type Format, type GenreMotif, type Pose } from "./poses-liste";

export * from "./poses-liste";
export type QualiteMotif = "haute" | "basse";

// ---------------------------------------------------------------------------------------------------------

function rnd(a: number): number {
  const x = Math.sin(a * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
const R2 = Math.SQRT2;
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Ce que la pose dit d'un point : distance au bord du carreau (po), repère du carreau (s le long, t en travers). */
interface Lieu { d: number; cx: number; cy: number; s: number; t: number; L: number; W: number }

interface Disposition {
  /** Période de base (po) : le motif se répète exactement. */
  periode: [number, number];
  lieu(X: number, Y: number): Lieu;
}

function boite(s: number, t: number, L: number, W: number, cx: number, cy: number): Lieu {
  return { d: Math.min(s, L - s, t, W - t), cx, cy, s, t, L, W };
}

/** Disposition d'une pose pour un carreau L x W (L = long). Bois « droite » : lattes décalées au hasard. */
function disposition(pose: Pose, L: number, W: number, genre: GenreMotif): Disposition {
  switch (pose) {
    case "droite": {
      if (genre === "bois") return lattes(L, W);
      return {
        periode: [L, W],
        lieu: (X, Y) => { const i = Math.floor(X / L), j = Math.floor(Y / W); return boite(X - i * L, Y - j * W, L, W, (i + 0.5) * L, (j + 0.5) * W); },
      };
    }
    case "demi": case "tiers": {
      const n = pose === "demi" ? 2 : 3;
      return {
        periode: [L, n * W],
        lieu: (X, Y) => {
          const j = Math.floor(Y / W), off = (mod(j, n) * L) / n, i = Math.floor((X + off) / L);
          return boite(X + off - i * L, Y - j * W, L, W, (i + 0.5) * L - off, (j + 0.5) * W);
        },
      };
    }
    case "verticale":
      return {
        periode: [W, L],
        lieu: (X, Y) => { const i = Math.floor(X / W), j = Math.floor(Y / L); return boite(Y - j * L, X - i * W, L, W, (i + 0.5) * W, (j + 0.5) * L); },
      };
    case "chevrons": return chevrons(L, W);
    case "pointHongrie": {
      // bandes verticales de largeur B ; lames à 45° (alternées d'une bande à l'autre), bouts coupés sur la ligne de bande
      const B = L / R2, P = W * R2;
      return {
        periode: [2 * B, P],
        lieu: (X, Y) => {
          const i = Math.floor(X / B), lx = X - i * B, impair = mod(i, 2) === 1;
          const dd = Y + (impair ? B - lx : lx), k = Math.floor(dd / P), m = dd - k * P;
          const t = m / R2, s = (impair ? B - lx : lx) * R2;
          return { d: Math.min(t, W - t, lx, B - lx), cx: (i + 0.5) * B, cy: (k + 0.5) * P - B / 2, s, t, L, W };
        },
      };
    }
    case "diagonale": {
      // grille droite tournée de 45° ; période carrée √2 · i · L où i · L / W est entier
      let i = 1;
      while (i < 8 && Math.abs((i * L) / W - Math.round((i * L) / W)) > 0.02) i++;
      const P = R2 * i * L;
      return {
        periode: [P, P],
        lieu: (X, Y) => {
          const a = (X + Y) / R2, b = (Y - X) / R2, ia = Math.floor(a / L), ib = Math.floor(b / W);
          const ca = (ia + 0.5) * L, cb = (ib + 0.5) * W;
          return boite(a - ia * L, b - ib * W, L, W, (ca - cb) / R2, (ca + cb) / R2);
        },
      };
    }
    case "vannerie": {
      // blocs carrés de côté L contenant n carreaux ; sens alterné en damier
      const n = Math.max(1, Math.round(L / W)), w = L / n;
      return {
        periode: [2 * L, 2 * L],
        lieu: (X, Y) => {
          const bi = Math.floor(X / L), bj = Math.floor(Y / L), lx = X - bi * L, ly = Y - bj * L;
          if (mod(bi + bj, 2) === 0) { const k = Math.floor(ly / w); return boite(lx, ly - k * w, L, w, (bi + 0.5) * L, bj * L + (k + 0.5) * w); }
          const k = Math.floor(lx / w); return boite(ly, lx - k * w, L, w, bi * L + (k + 0.5) * w, (bj + 0.5) * L);
        },
      };
    }
  }
}

/**
 * Formes (C1) : pose propre, distance au bord exacte (ou presque pour l'arabesque). Tailles : hexagone 3 po entre
 * côtés plats, arabesque 4 x 5 po, écaille 3 po de large, penny 3/4 po (entraxe ; le joint est pris dedans).
 */
function dispositionForme(forme: FormeSpeciale): Disposition {
  switch (forme) {
    case "hexagone": case "penny": {
      // réseau hexagonal (rangées horizontales décalées) : a = demi-entraxe, R = rayon du sommet
      const a = forme === "hexagone" ? 1.5 : 0.375, R = (2 * a) / Math.sqrt(3), dy = 1.5 * R;
      const n2 = [0.5, Math.sqrt(3) / 2], n3 = [-0.5, Math.sqrt(3) / 2];
      return {
        periode: [2 * a, 2 * dy],
        lieu: (X, Y) => {
          let best = Infinity, cx = 0, cy = 0;
          const j0 = Math.round(Y / dy);
          for (let j = j0 - 1; j <= j0 + 1; j++) {
            const off = mod(j, 2) === 1 ? a : 0, i = Math.round((X - off) / (2 * a));
            const x = i * 2 * a + off, y = j * dy, dd = (X - x) ** 2 + (Y - y) ** 2;
            if (dd < best) { best = dd; cx = x; cy = y; }
          }
          const qx = X - cx, qy = Y - cy;
          const d = forme === "penny" ? a - Math.sqrt(best)
            : a - Math.max(Math.abs(qx), Math.abs(qx * n2[0] + qy * n2[1]), Math.abs(qx * n3[0] + qy * n3[1]));
          return { d, cx, cy, s: qx + a, t: qy + a, L: 2 * a, W: 2 * a };
        },
      };
    }
    case "ecaille": {
      // disques de rayon r en rangées décalées de r ; la rangée du DESSUS recouvre celle du dessous : bas arrondi, pointe en haut
      const r = 1.5;
      return {
        periode: [2 * r, 2 * r],
        lieu: (X, Y0) => {
          // canvas : Y descend ; on travaille avec Y vers le haut (la rangée du dessus recouvre celle du dessous)
          const Y = -Y0;
          const dans = (j: number) => {
            const off = mod(j, 2) === 1 ? r : 0, i = Math.round((X - off) / (2 * r));
            const cx = i * 2 * r + off, cy = j * r;
            return { cx, cy, dist: Math.hypot(X - cx, Y - cy) };
          };
          for (let j = Math.ceil(Y / r) + 1; j >= Math.floor(Y / r) - 1; j--) {
            const c = dans(j);
            if (c.dist >= r) continue;
            let d = r - c.dist;
            for (const [ox, oy] of [[-r, r], [r, r], [0, 2 * r]]) d = Math.min(d, Math.hypot(X - c.cx - ox, Y - c.cy - oy) - r);
            return { d, cx: c.cx, cy: -c.cy, s: X - c.cx + r, t: Y - c.cy + r, L: 2 * r, W: 2 * r };
          }
          return { d: 0, cx: 0, cy: 0, s: 0, t: 0, L: 2 * r, W: 2 * r };
        },
      };
    }
    case "arabesque": {
      // losanges (s, t) dont chaque côté devient une courbe en S symétrique par son milieu : col pointu en haut et en
      // bas, renflements sur les côtés. A = largeur, B = hauteur d'un carreau.
      const A = 4, B = 5, k = 0.13, w = (f: number) => k * Math.sin(2 * Math.PI * f);
      const g = Math.hypot(1 / A, 1 / B);
      return {
        periode: [A, B],
        lieu: (X, Y) => {
          const s = X / A + Y / B, t = Y / B - X / A;
          const fs = s - w(mod(t, 1)), ft = t - w(mod(s, 1));
          const i = Math.floor(fs), j = Math.floor(ft);
          const d = Math.min(fs - i, i + 1 - fs, ft - j, j + 1 - ft) / g;
          const cx = (i - j) * A / 2, cy = (i + j + 1) * B / 2;
          return { d, cx, cy, s: X - cx + A / 2, t: Y - cy + B / 2, L: A, W: B };
        },
      };
    }
  }
}

/** Chevrons (herringbone) à bouts d'équerre, colonnes de « V » verticales. Repère tourné de 45°, unité = W. */
function chevrons(L: number, W: number): Disposition {
  const n = L / W;
  return {
    periode: [R2 * L, R2 * W],
    lieu: (X, Y) => {
      // a, b : repère du chevron (lames horizontales H et verticales V en escalier le long de (1, 1))
      const a = (Y - X) / (R2 * W), b = (Y + X) / (R2 * W);
      const c = b - a, m0 = Math.floor((-n - c) / (2 * n));
      for (let m = m0 - 1; m <= m0 + 2; m++) {
        const a2 = a - m * n, b2 = b + m * n;
        let k = Math.floor(b2);
        if (a2 >= k && a2 < k + n) {
          const s = (a2 - k) * W, t = (b2 - k) * W, ca = k + n / 2 + m * n, cb = k + 0.5 - m * n;
          return { d: Math.min(s, L - s, t, W - t), cx: ((cb - ca) * W) / R2, cy: ((ca + cb) * W) / R2, s, t, L, W };
        }
        k = Math.floor(a2);
        if (b2 >= k + 1 && b2 < k + 1 + n) {
          const s = (b2 - k - 1) * W, t = (a2 - k) * W, ca = k + 0.5 + m * n, cb = k + 1 + n / 2 - m * n;
          return { d: Math.min(s, L - s, t, W - t), cx: ((cb - ca) * W) / R2, cy: ((ca + cb) * W) / R2, s, t, L, W };
        }
      }
      return { d: 0, cx: 0, cy: 0, s: 0, t: 0, L, W };
    },
  };
}

/** Plancher en lattes décalées (comme textures.ts) : rangées de largeur W, longueurs 0,45 à 0,95 de la période. */
function lattes(Lmax: number, W: number): Disposition {
  const P = Math.max(48, Lmax), rangs = Math.max(2, Math.round(48 / W)), Wr = (rangs * W) / rangs;
  const coupes: number[][] = [];
  for (let r = 0; r < rangs; r++) {
    const x0 = -rnd(r) * P * 0.6, c = [x0];
    let x = x0, k = 0;
    while (x < x0 + P) { x += P * (0.45 + rnd(r * 31 + k) * 0.5); k++; c.push(x); }
    c[c.length - 1] = x0 + P; // la dernière finit pile où la première commence (enroulement)
    coupes.push(c);
  }
  return {
    periode: [P, rangs * Wr],
    lieu: (X, Y) => {
      const r = mod(Math.floor(Y / Wr), rangs), c = coupes[r], t = Y - Math.floor(Y / Wr) * Wr;
      let x = X; while (x < c[0]) x += P; while (x >= c[0] + P) x -= P;
      let k = 0; while (k < c.length - 2 && x >= c[k + 1]) k++;
      const L = c[k + 1] - c[k], s = x - c[k];
      return { d: Math.min(s, L - s, t, Wr - t), cx: c[k] + L / 2 + r * 1000, cy: r * Wr + Wr / 2, s, t, L, W: Wr };
    },
  };
}

// --- Rendu des cartes ---------------------------------------------------------------------------------------

interface Reglage {
  joint: number;      // largeur du joint (po)
  chanfrein: number;  // largeur du bord arrondi (po)
  creux: number;      // profondeur du joint (po)
  couleurJoint: number;
  cible: number;      // luminance moyenne visée de l'albédo
  varTon: number;     // variation de ton d'un carreau à l'autre
  varRug: number;
  force: number;      // normalScale conseillé
}
const REGLAGES: Record<GenreMotif, Reglage> = {
  ceramique: { joint: 0.11, chanfrein: 0.09, creux: 0.06, couleurJoint: 0.8, cible: 0.93, varTon: 0.035, varRug: 0.12, force: 1 },
  zellige: { joint: 0.14, chanfrein: 0.16, creux: 0.08, couleurJoint: 0.8, cible: 0.89, varTon: 0.08, varRug: 0.6, force: 1 },
  bois: { joint: 0.03, chanfrein: 0.05, creux: 0.025, couleurJoint: 0.55, cible: 0.87, varTon: 0.11, varRug: 0.2, force: 0.8 },
};

export interface CartesMotif {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  /** Taille couverte par une répétition (po) : repeat = 1 / pouces. */
  pouces: [number, number];
  force: number;
  /** Carte de rugosité absolue pour une rugosité de base (poser roughness = 1). */
  rugosite(base: number): THREE.Texture;
}

interface Champs { lx: number; ly: number; P: [number, number]; alb: Float32Array; carreau: Float32Array; h: Float32Array; joint: Float32Array; ton: Float32Array }

/** Réglages de céramique d'un motif (C1, C3) : forme, couleur et largeur du joint, teinte du carreau. */
export interface ExtraMotif {
  forme?: FormeSpeciale;
  /** Couleur du joint (#rrggbb) : l'albédo est alors EN COULEUR (carreau teinté par `teinte`, joint de cette couleur). */
  joint?: string;
  /** Largeur du joint (po). */
  largeurJoint?: number;
  /** Couleur du carreau (#rrggbb), obligatoire avec `joint`. */
  teinte?: string;
  /** Zellige ondulé sur un carreau de céramique : surface bosselée, bords irréguliers, reflets carreau par carreau. */
  ondule?: boolean;
}

const cacheCartes = new Map<string, CartesMotif>();

function generer(genre: GenreMotif, f: Format, pose: Pose, qualite: QualiteMotif, extra: ExtraMotif = {}): Champs {
  // ondulé : glaçure et relief du zellige (variation de rugosité, force du relief), joints de la céramique
  const R00 = REGLAGES[genre], ond = genre === "zellige" || !!extra.ondule;
  const R0 = extra.ondule && genre !== "zellige" ? { ...R00, varRug: REGLAGES.zellige.varRug, force: REGLAGES.zellige.force, varTon: Math.max(R00.varTon, 0.05) } : R00, dispo = extra.forme ? dispositionForme(extra.forme) : disposition(pose, f.long, f.court, genre);
  // joint choisi : largeur imposée ; un joint plus fin garde un chanfrein proportionné
  const R = extra.largeurJoint ? { ...R0, joint: extra.largeurJoint, chanfrein: Math.min(R0.chanfrein, Math.max(0.05, extra.largeurJoint * 0.9)) } : R0;
  // période : au moins ~24 po (et deux carreaux) de chaque côté, au plus 64 po
  const P = dispo.periode.map((p) => {
    const voulu = Math.max(24, 2 * Math.min(f.long, 24));
    return p * Math.max(1, Math.min(Math.ceil(voulu / p), Math.floor(64 / p) || 1));
  }) as [number, number];
  // densité : 24 px/po (haute), davantage pour les petites formes (penny) et les joints fins, au plus 1024 px
  const voulu = (genre === "bois" ? 16 : extra.forme === "penny" || (extra.largeurJoint ?? 1) < 0.1 ? 40 : 24);
  const max = qualite === "basse" ? 512 : 1024, ppp = Math.min((qualite === "basse" ? 0.5 : 1) * voulu, max / Math.max(P[0], P[1]));
  const lx = Math.max(8, Math.round(P[0] * ppp)), ly = Math.max(8, Math.round(P[1] * ppp));
  const n = lx * ly, alb = new Float32Array(n), carreau = new Float32Array(n), h = new Float32Array(n), joint = new Float32Array(n), ton = new Float32Array(n);
  const demiJ = R.joint / 2;
  for (let j = 0; j < ly; j++) for (let i = 0; i < lx; i++) {
    const X = ((i + 0.5) * P[0]) / lx, Y = ((j + 0.5) * P[1]) / ly, k = j * lx + i;
    const u = dispo.lieu(X, Y);
    // identifiant périodique du carreau (centre ramené dans la période)
    const id = Math.round(mod(u.cx, P[0]) * 8) * 7919 + Math.round(mod(u.cy, P[1]) * 8) * 104729 + 1;
    let d = u.d - demiJ;
    if (ond) d += (Math.sin(X * 3.1 + id) * Math.sin(Y * 2.3 - id) - 0.3) * 0.035; // bords irréguliers
    const tt = Math.max(0, Math.min(1, d / R.chanfrein)), prof = d <= 0 ? 0 : Math.sqrt(1 - (1 - tt) * (1 - tt));
    const base = 1 + (rnd(id) - 0.5) * 2 * R.varTon;
    let v = base, hh = prof * R.creux, g = rnd(id * 7.7) * 2 - 1;
    if (ond) {
      const a = id, su = u.s / u.L, tv = u.t / u.W;
      const bombe = (1 - (2 * su - 1) ** 2) * (1 - (2 * tv - 1) ** 2);
      const pente = (su - 0.5) * (rnd(a * 3.1) - 0.5) * 0.06 + (tv - 0.5) * (rnd(a * 5.7) - 0.5) * 0.05;
      const onde = Math.sin(su * Math.PI * (1.5 + rnd(a * 7.3) * 2) + rnd(a * 9.1) * 6) * Math.sin(tv * Math.PI * (1.2 + rnd(a * 11.3) * 2) + rnd(a * 13.7) * 6);
      const fine = Math.sin(X * 9 + Y * 3 + a) * Math.sin(Y * 6 - X * 2.5 + a * 2);
      hh += prof * (bombe * (0.03 + rnd(a * 17.9) * 0.04) + pente + onde * 0.025 + fine * 0.004);
      g = onde * 0.7 + fine * 0.3;
      // glaçure : plus claire sur les bosses, plus foncée où elle s'accumule (bords)
      v *= 1 + onde * 0.035 + (prof - 1) * 0.06;
    } else if (genre === "bois") {
      const sd = rnd(id * 1.3) * 100, freq = 1.6 + rnd(id * 2.9) * 1.6;
      const warp = Math.sin(u.s * 0.3 + sd) * 0.22 + Math.sin(u.s * 0.85 + sd * 2) * 0.07;
      const q = Math.abs(Math.sin(Math.PI * (u.t + warp) * freq));
      const ligne = q ** 12, fibre = Math.sin(u.t * 37 + Math.sin(u.s * 2.1 + sd) * 2.5) * 0.5 + 0.5;
      v *= 1 - 0.16 * ligne - 0.05 * fibre;
      hh -= prof * ligne * 0.004;
      g = ligne * 2 - 1;
    } else {
      hh += prof * (rnd(id * 3.3) - 0.5) * 0.008; // planéité imparfaite
      v *= 0.985 + 0.015 * prof;
    }
    const pj = 1 - prof;
    carreau[k] = v;
    alb[k] = v * (1 - pj) + R.couleurJoint * pj;
    h[k] = hh; joint[k] = pj; ton[k] = g;
  }
  // luminance moyenne recalée sur la cible (fidélité des couleurs)
  let somme = 0;
  for (let k = 0; k < n; k++) somme += alb[k];
  const f2 = R.cible / (somme / n);
  for (let k = 0; k < n; k++) { alb[k] = Math.min(1, alb[k] * f2); carreau[k] = Math.min(1, carreau[k] * f2); }
  return { lx, ly, P, alb, carreau, h, joint, ton };
}

function nouveauCanvas(l: number, h: number) {
  const c = document.createElement("canvas");
  c.width = l; c.height = h;
  const g = c.getContext("2d")!;
  return { c, g, im: g.createImageData(l, h) };
}

function versTexture(c: HTMLCanvasElement, P: [number, number], couleur: boolean, aniso: number): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / P[0], 1 / P[1]);
  t.colorSpace = couleur ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  return t;
}

const versLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const versSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
function rgbLin(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [versLin(((n >> 16) & 255) / 255), versLin(((n >> 8) & 255) / 255), versLin((n & 255) / 255)];
}

/**
 * Cartes d'un motif (albédo, normale, rugosité) ; en cache. `extra` (céramique réglable) : forme, joint de couleur
 * (albédo alors en couleur, le matériau garde une couleur blanche), largeur du joint. Sans `extra` : rendu d'origine.
 */
export function cartesMotif(genre: GenreMotif, format: string | Format, pose: Pose, qualite: QualiteMotif = "haute", extra: ExtraMotif = {}): CartesMotif {
  const f = typeof format === "string" ? lireFormat(format) : format;
  pose = posePermise(genre, pose);
  if (genre === "bois") extra = {};
  const couleur = extra.joint && extra.teinte ? { joint: rgbLin(extra.joint), carreau: rgbLin(extra.teinte) } : null;
  const cle = `${genre}|${extra.forme ?? `${f.court}x${f.long}`}|${pose}|${qualite}|${extra.largeurJoint ?? ""}|${couleur ? `${extra.joint}/${extra.teinte}` : ""}${extra.ondule ? "|ondule" : ""}`;
  const deja = cacheCartes.get(cle);
  if (deja) return deja;
  const R = extra.ondule && genre !== "zellige" ? { ...REGLAGES[genre], varRug: REGLAGES.zellige.varRug, force: REGLAGES.zellige.force } : REGLAGES[genre], ch = generer(genre, f, pose, qualite, extra), { lx, ly, P } = ch, aniso = qualite === "basse" ? 4 : 8;

  // albédo (sRGB : la valeur grise est écrite telle quelle, comme textures.ts) ; joint de couleur : carreau teinté
  // (même résultat que gris × couleur du matériau) et joint de la couleur choisie, légèrement ombré au fond
  const A = nouveauCanvas(lx, ly);
  for (let k = 0; k < lx * ly; k++) {
    const o = k * 4;
    if (couleur) {
      const pj = ch.joint[k], gris = versLin(ch.carreau[k]), fond = 0.9 + 0.1 * (1 - pj);
      for (let c = 0; c < 3; c++) A.im.data[o + c] = versSrgb(Math.min(1, couleur.carreau[c] * gris * (c === 2 ? 0.995 : 1) * (1 - pj) + couleur.joint[c] * fond * pj)) * 255;
      A.im.data[o + 3] = 255;
      continue;
    }
    const v = ch.alb[k] * 255;
    A.im.data[o] = v; A.im.data[o + 1] = genre === "bois" ? v * 0.982 : v; A.im.data[o + 2] = genre === "bois" ? v * 0.955 : v * 0.995; A.im.data[o + 3] = 255;
  }
  A.g.putImageData(A.im, 0, 0);

  // normale (Sobel enroulé, pente par pouce ; rangée qui descend = v qui diminue → n = (-gx, gy, 1))
  const N = nouveauCanvas(lx, ly), H = ch.h, dx = P[0] / lx, dy = P[1] / ly;
  const at = (i: number, j: number) => H[mod(j, ly) * lx + mod(i, lx)];
  for (let j = 0; j < ly; j++) for (let i = 0; i < lx; i++) {
    const gx = ((at(i + 1, j - 1) + 2 * at(i + 1, j) + at(i + 1, j + 1)) - (at(i - 1, j - 1) + 2 * at(i - 1, j) + at(i - 1, j + 1))) / (8 * dx);
    const gy = ((at(i - 1, j + 1) + 2 * at(i, j + 1) + at(i + 1, j + 1)) - (at(i - 1, j - 1) + 2 * at(i, j - 1) + at(i + 1, j - 1))) / (8 * dy);
    const l = Math.hypot(gx, gy, 1), o = (j * lx + i) * 4;
    N.im.data[o] = (-gx / l * 0.5 + 0.5) * 255; N.im.data[o + 1] = (gy / l * 0.5 + 0.5) * 255; N.im.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; N.im.data[o + 3] = 255;
  }
  N.g.putImageData(N.im, 0, 0);

  const rugs = new Map<number, THREE.Texture>();
  const cartes: CartesMotif = {
    albedo: versTexture(A.c, P, true, aniso),
    normal: versTexture(N.c, P, false, aniso),
    pouces: P,
    force: R.force,
    rugosite(base: number) {
      const b = Math.round(Math.max(0.04, Math.min(1, base)) * 20) / 20;
      const deja2 = rugs.get(b);
      if (deja2) return deja2;
      const G = nouveauCanvas(lx, ly), mat = Math.max(0.85, b);
      for (let k = 0; k < lx * ly; k++) {
        const carreau = Math.max(0.04, Math.min(1, b * (1 + ch.ton[k] * R.varRug)));
        const v = (carreau + (mat - carreau) * Math.min(1, ch.joint[k] * 1.4)) * 255, o = k * 4;
        G.im.data[o] = v; G.im.data[o + 1] = v; G.im.data[o + 2] = v; G.im.data[o + 3] = 255;
      }
      G.g.putImageData(G.im, 0, 0);
      const t = versTexture(G.c, P, false, aniso);
      rugs.set(b, t);
      return t;
    },
  };
  cacheCartes.set(cle, cartes);
  return cartes;
}
