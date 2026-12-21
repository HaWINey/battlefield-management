/**
 * Évier modélisé (styles d'évier offerts, scene/equipements.ts) : vraie cuve découpée dans le comptoir. Module PUR.
 *
 *  - geometrieEvier : découpe (repère du module évier : s le long du mur, t vers la pièce), fond de cuve, cuves ;
 *  - piecesEvier : boîtes de la cuve (fond, parois, séparateur, rebord, tablier, bonde) ;
 *  - decouperPourEvier : après le build, retire la découpe des comptoirs et abaisse la caisse de l'armoire de l'évier
 *    sous le fond de la cuve (côtés et traverse ajoutés pour garder l'allure de l'armoire) ; les portes montent jusqu'à
 *    la mince traverse sous le comptoir (portesHautes), devant la caisse abaissée : aucune fausse façade de tiroir.
 *
 * Mesures (po) : comptoir à 36, cuve de 9 po de creux (fond à 27), parois de 0,35 ; évier simple ≤ 30 po, double ≤ 33,
 * tablier ≤ 33 avec une façade de 10 po qui dépasse les portes de 1,25 po.
 */

import type { Materiau } from "../scene/schema";
import type { EvierResolu } from "../scene/equipements";
import { boiteLocale, soustraireRect, type Repere } from "./repere";
import type { Boite } from "./types";

export const DESSUS_COMPTOIR = 36;
export const FOND_CUVE = 27;
const PAROI = 0.35;

export interface GeometrieEvier {
  /** Découpe du comptoir (repère du module). */
  decoupe: { s0: number; s1: number; t0: number; t1: number };
  /** Cuves (une, ou deux pour un évier double). */
  cuves: { s0: number; s1: number }[];
  /** Avant de la cuve (t) : la façade du tablier dépasse l'armoire. */
  avant: number;
  zFond: number;
  /** Dessus de la caisse de l'armoire sous l'évier. */
  zCaisse: number;
}

export function geometrieEvier(L: number, D: number, e: Pick<EvierResolu, "type">): GeometrieEvier {
  const largeur = e.type === "simple" ? Math.min(L - 6, 30) : Math.min(L - (e.type === "tablier" ? 3 : 4), 33);
  const W = Math.max(12, Math.min(largeur, L - 1));
  const s0 = (L - W) / 2, s1 = s0 + W;
  const t0 = e.type === "tablier" ? 3 : 3.5;
  const avant = e.type === "tablier" ? D + 1.25 : Math.min(D - 3, 22.5);
  const cuves = e.type === "double" ? [{ s0, s1: (s0 + s1) / 2 - 0.75 }, { s0: (s0 + s1) / 2 + 0.75, s1 }] : [{ s0, s1 }];
  return {
    // tablier : la découpe traverse aussi le débord du comptoir devant les portes (le comptoir s'arrête aux côtés de la cuve)
    decoupe: { s0, s1, t0, t1: e.type === "tablier" ? D + 3 : avant },
    cuves, avant, zFond: FOND_CUVE,
    zCaisse: e.type === "tablier" ? 25.5 : FOND_CUVE - 1,
  };
}

export type Fabrique = (s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, reste: Omit<Boite, "x" | "y" | "z" | "w" | "d" | "h">) => void;

/** Boîtes de la cuve, dans le repère du module évier. */
export function piecesEvier(B: Fabrique, L: number, D: number, e: EvierResolu, metal: Materiau = "poignees"): void {
  const g = geometrieEvier(L, D, e);
  const m: Materiau = e.materiau, z0 = g.zFond, P = PAROI;
  const t0 = g.decoupe.t0, t1 = g.avant;
  const S0 = g.cuves[0].s0, S1 = g.cuves[g.cuves.length - 1].s1;
  const boite = { k: "boite" as const, m };
  if (e.type === "tablier") {
    // fond, arrière, côtés jusqu'au dessus du comptoir ; façade (tablier) de 10 po qui dépasse les portes
    B(S0, S1, t0, t1, z0 - P, z0, boite);
    B(S0, S1, t0, t0 + P, z0, DESSUS_COMPTOIR, boite);
    B(S0, S0 + P, t0, t1, z0, DESSUS_COMPTOIR, boite);
    B(S1 - P, S1, t0, t1, z0, DESSUS_COMPTOIR, boite);
    B(S0, S1, D - 0.6, t1, g.zCaisse + 0.5, DESSUS_COMPTOIR, boite);
  } else {
    // sous le comptoir : parois jusqu'au dessous du comptoir (la tranche du comptoir se voit) ; à rebord : jusqu'au
    // dessus, avec un rebord de 1 po posé sur le comptoir
    const haut = e.pose === "rebord" ? DESSUS_COMPTOIR : DESSUS_COMPTOIR - 1.5;
    for (const c of g.cuves) {
      B(c.s0, c.s1, t0, t1, z0 - P, z0, boite);
      B(c.s0, c.s1, t0, t0 + P, z0, haut, boite);
      B(c.s0, c.s1, t1 - P, t1, z0, haut, boite);
      B(c.s0, c.s0 + P, t0, t1, z0, haut, boite);
      B(c.s1 - P, c.s1, t0, t1, z0, haut, boite);
    }
    if (g.cuves.length > 1) B(g.cuves[0].s1, g.cuves[1].s0, t0, t1, z0, DESSUS_COMPTOIR - (e.pose === "rebord" ? 0 : 0.6), boite);
    if (e.pose === "rebord") {
      const r = 1, h = 0.2, z = DESSUS_COMPTOIR;
      B(S0 - r, S1 + r, t0 - r, t0, z, z + h, boite);
      B(S0 - r, S1 + r, t1, t1 + r, z, z + h, boite);
      B(S0 - r, S0, t0, t1, z, z + h, boite);
      B(S1, S1 + r, t0, t1, z, z + h, boite);
    }
  }
  // bonde de chaque cuve (vers l'arrière, comme d'habitude), au fini du robinet
  for (const p of positionsBondes(L, D, e)) bonde(B, p.s, p.t, z0, metal);
}

/** Centre de la bonde de chaque cuve (repère du module évier) : le broyeur se pose sous la première. */
export function positionsBondes(L: number, D: number, e: Pick<EvierResolu, "type">): { s: number; t: number }[] {
  const g = geometrieEvier(L, D, e);
  return g.cuves.map((c) => ({ s: (c.s0 + c.s1) / 2, t: g.decoupe.t0 + (g.avant - g.decoupe.t0) * 0.45 }));
}

/**
 * Bonde (drain) d'un évier, d'une vasque ou d'un bain : collerette ronde en métal avec un léger rebord, au fini du
 * robinet (`metal` : finiRobinet en cuisine, finiRobinetterie en salle de bain), jamais un trou noir. `r` = rayon de la
 * collerette (po). Évier (crépine) : panier percé d'un anneau de petits trous, bouton central en relief (on le voit
 * même en noir mat) ; vasque et bain (clapet) : bouchon bombé en relief, mince jour sombre autour.
 */
export function bonde(B: Fabrique, u: number, t: number, z: number, metal: Materiau, r = 2.1, genre: "crepine" | "clapet" = "crepine"): void {
  const cyl = { k: "boite" as const, m: metal, forme: "cylindre" as const, axe: "z" as const };
  // trous et jour : sombres ; sur un fini noir, on y voit le panier d'inox (sinon la bonde noire se lit comme un trou)
  const fond: Materiau = metal === "noirMat" || metal === "metalNoir" || metal === "noir" ? "inox" : "noir";
  const sombre = { k: "boite" as const, m: fond, forme: "cylindre" as const, axe: "z" as const };
  const disque = (rr: number, z0: number, z1: number, reste: typeof cyl | typeof sombre) => B(u - rr, u + rr, t - rr, t + rr, z0, z1, reste);
  // collerette : le rebord, assez épais pour que sa tranche accroche la lumière
  disque(r, z, z + 0.14, cyl);
  if (genre === "clapet") {
    disque(r * 0.8, z + 0.14, z + 0.16, sombre);
    disque(r * 0.74, z + 0.14, z + 0.42, cyl);
    return;
  }
  // crépine un peu en retrait du bord, anneau de 8 petits trous, bouton central en relief
  const ri = r * 0.72;
  disque(ri, z + 0.14, z + 0.17, cyl);
  const rt = r * 0.06, ra = r * 0.45;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4, x = u + Math.cos(a) * ra, y = t + Math.sin(a) * ra;
    B(x - rt, x + rt, y - rt, y + rt, z + 0.17, z + 0.182, sombre);
  }
  disque(r * 0.15, z + 0.17, z + 0.55, cyl);
}

/** Rectangle du plan d'une découpe locale (repère aligné sur les axes) ; null si le repère est en biais. */
function rectPlan(r: Repere, s0: number, s1: number, t0: number, t1: number): { x0: number; y0: number; x1: number; y1: number } | null {
  const b = boiteLocale(r, s0, s1, t0, t1, 0, 1, { k: "boite", m: "inox" });
  if (!b || b.rot) return null;
  return { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d };
}

const EPS = 1e-6;

/**
 * Découpe les comptoirs sous l'évier et abaisse la caisse de l'armoire de l'évier (boîtes du plan, en place).
 * `r` : repère du module évier ; `D` : sa profondeur.
 */
export function decouperPourEvier(boites: Boite[], r: Repere, e: EvierResolu, idEvier: string): Boite[] {
  const g = geometrieEvier(r.L, r.D, e);
  const trou = rectPlan(r, g.decoupe.s0, g.decoupe.s1, g.decoupe.t0, g.decoupe.t1);
  if (!trou) return boites;
  const aire = (trou.x1 - trou.x0) * (trou.y1 - trou.y0);
  const out: Boite[] = [];
  for (const b of boites) {
    if (b.rot || b.module === idEvier) { out.push(b); continue; }
    const ix = Math.min(b.x + b.w, trou.x1) - Math.max(b.x, trou.x0), iy = Math.min(b.y + b.d, trou.y1) - Math.max(b.y, trou.y0);
    if (ix <= EPS || iy <= EPS) { out.push(b); continue; }
    if (b.k === "comptoir" && b.z + b.h > g.zFond) {
      // comptoir : le trou retiré (rectangles restants)
      for (const q of soustraireRect({ a0: b.x, a1: b.x + b.w, b0: b.y, b1: b.y + b.d }, [{ a0: trou.x0, a1: trou.x1, b0: trou.y0, b1: trou.y1 }])) {
        out.push({ ...b, x: q.a0, w: q.a1 - q.a0, y: q.b0, d: q.b1 - q.b0 });
      }
      continue;
    }
    if (b.k === "caisson" && b.z <= 1 && b.z + b.h > g.zCaisse && ix * iy > aire * 0.3) {
      // armoire de l'évier : caisse sous la cuve, portes seulement (plus de tiroir)
      const haut = b.z + b.h;
      out.push({ ...b, h: g.zCaisse - b.z, tiroir: false, hauteurCaisse: b.h, ...(e.type !== "tablier" ? { portesHautes: true } : {}) });
      if (e.type !== "tablier") out.push(...panneauxAuDessus(b, g.zCaisse, haut));
      // tablier : la façade de la cuve occupe sa largeur ; de chaque côté, des montants pleins (fausses façades fixes) et
      // les côtés et le fond de la caisse ferment l'armoire jusqu'au comptoir (aucun trou sur l'intérieur)
      else out.push(...panneauxAuDessus(b, g.zCaisse, haut, trou));
      continue;
    }
    out.push(b);
  }
  return out;
}

/** Fausse façade, côtés et fond d'une armoire d'évier entre la caisse abaissée et le dessous du comptoir. */
function panneauxAuDessus(b: Boite, z0: number, z1: number, tablier?: { x0: number; y0: number; x1: number; y1: number }): Boite[] {
  const ep = 0.75, h = z1 - z0, base = { k: "boite" as const, m: b.m, zone: b.zone, module: b.module, ...(b.ilot ? { ilot: true } : {}) };
  const face = b.face ?? "y+";
  const out: Boite[] = [];
  // façade : pleine, ou deux montants de part et d'autre de la façade d'un évier à tablier
  const segments = (a0: number, a1: number, t0?: number, t1?: number): [number, number][] =>
    t0 === undefined || t1 === undefined ? [[a0, a1]] : ([[a0, Math.max(a0, t0)], [Math.min(a1, t1), a1]] as [number, number][]).filter(([p, q]) => q - p > 0.05);
  if (face === "y+" || face === "y-") {
    const yAvant = face === "y+" ? b.y + b.d - ep : b.y, yArr = face === "y+" ? b.y : b.y + b.d - ep;
    // montants d'un tablier : au ras des portes (posés devant la caisse comme elles), sinon derrière les portes hautes
    const yF = tablier ? (face === "y+" ? b.y + b.d + 0.06 : b.y - 0.06 - ep) : yAvant + (face === "y+" ? 0.06 : -0.06);
    for (const [x0, x1] of segments(b.x, b.x + b.w, tablier?.x0, tablier?.x1)) out.push({ ...base, x: x0, y: yF, z: z0, w: x1 - x0, d: ep, h });
    out.push({ ...base, x: b.x, y: b.y, z: z0, w: ep, d: b.d, h }, { ...base, x: b.x + b.w - ep, y: b.y, z: z0, w: ep, d: b.d, h });
    out.push({ ...base, x: b.x, y: yArr, z: z0, w: b.w, d: ep, h });
  } else {
    const xAvant = face === "x+" ? b.x + b.w - ep : b.x, xArr = face === "x+" ? b.x : b.x + b.w - ep;
    const xF = tablier ? (face === "x+" ? b.x + b.w + 0.06 : b.x - 0.06 - ep) : xAvant + (face === "x+" ? 0.06 : -0.06);
    for (const [y0, y1] of segments(b.y, b.y + b.d, tablier?.y0, tablier?.y1)) out.push({ ...base, x: xF, y: y0, z: z0, w: ep, d: y1 - y0, h });
    out.push({ ...base, x: b.x, y: b.y, z: z0, w: b.w, d: ep, h }, { ...base, x: b.x, y: b.y + b.d - ep, z: z0, w: b.w, d: ep, h });
    out.push({ ...base, x: xArr, y: b.y, z: z0, w: ep, d: b.d, h });
  }
  return out;
}
