/**
 * Repère local d'un module ou d'un mur : origine (coin arrière au début), u le long, n vers l'avant.
 * s ∈ [0, L] le long, t ∈ [0, D] de l'arrière vers l'avant, z en hauteur. Module PUR.
 */

import type { Face, Point } from "../scene/schema";
import type { Boite } from "./types";

export interface Repere {
  o: Point;
  u: Point;
  n: Point;
  /** Longueur (le long de u) et profondeur (le long de n). */
  L: number;
  D: number;
  face: Face;
}

const EPS = 1e-6;

export function faceDe(n: Point): Face | null {
  const [nx, ny] = n;
  if (Math.abs(nx) < EPS && Math.abs(ny - 1) < EPS) return "y+";
  if (Math.abs(nx) < EPS && Math.abs(ny + 1) < EPS) return "y-";
  if (Math.abs(ny) < EPS && Math.abs(nx - 1) < EPS) return "x+";
  if (Math.abs(ny) < EPS && Math.abs(nx + 1) < EPS) return "x-";
  return null;
}

/** Repère d'une emprise libre (x, y, w, d) dont l'avant regarde `face`. */
export function repereLibre(x: number, y: number, w: number, d: number, face: Face): Repere {
  switch (face) {
    case "y+": return { o: [x, y], u: [1, 0], n: [0, 1], L: w, D: d, face };
    case "y-": return { o: [x, y + d], u: [1, 0], n: [0, -1], L: w, D: d, face };
    case "x+": return { o: [x, y], u: [0, 1], n: [1, 0], L: d, D: w, face };
    case "x-": return { o: [x + w, y], u: [0, 1], n: [-1, 0], L: d, D: w, face };
  }
}

/** Point du plan pour (s, t). */
export function pointLocal(r: Pick<Repere, "o" | "u" | "n">, s: number, t: number): Point {
  return [r.o[0] + r.u[0] * s + r.n[0] * t, r.o[1] + r.u[1] * s + r.n[1] * t];
}

/**
 * Boîte locale (s0..s1, t0..t1, z0..z1) → boîte du plan. Repère aligné sur les axes : boîte droite ;
 * sinon : boîte tournée autour de son centre (rot en radians, sens three.js).
 */
export function boiteLocale(
  r: Pick<Repere, "o" | "u" | "n">,
  s0: number, s1: number, t0: number, t1: number, z0: number, z1: number,
  reste: Omit<Boite, "x" | "y" | "z" | "w" | "d" | "h">,
): Boite | null {
  const ls = s1 - s0, lt = t1 - t0, h = z1 - z0;
  if (ls <= EPS || lt <= EPS || h <= EPS) return null;
  const aligne = Math.abs(r.u[0] * r.u[1]) < EPS;
  if (aligne) {
    const a = pointLocal(r, s0, t0), b = pointLocal(r, s1, t1);
    const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
    return { ...reste, x, y, z: z0, w: Math.abs(b[0] - a[0]), d: Math.abs(b[1] - a[1]), h };
  }
  const c = pointLocal(r, (s0 + s1) / 2, (t0 + t1) / 2);
  // three.js : rotation.y = θ envoie l'axe x local sur (cos θ, −sin θ) dans le plan (x, y-plan = z three).
  const rot = Math.atan2(-r.u[1], r.u[0]);
  return { ...reste, x: c[0] - ls / 2, y: c[1] - lt / 2, z: z0, w: ls, d: lt, h, rot };
}

export interface Rect2 { a0: number; a1: number; b0: number; b1: number }

/** Soustrait des trous d'un rectangle (a = le long, b = hauteur) → rectangles restants, sans chevauchement. */
export function soustraireRect(r: Rect2, trous: Rect2[]): Rect2[] {
  let restes: Rect2[] = [r];
  for (const t of trous) {
    const suivants: Rect2[] = [];
    for (const q of restes) {
      const a0 = Math.max(q.a0, t.a0), a1 = Math.min(q.a1, t.a1), b0 = Math.max(q.b0, t.b0), b1 = Math.min(q.b1, t.b1);
      if (a0 >= a1 - EPS || b0 >= b1 - EPS) { suivants.push(q); continue; }
      // gauche et droite pleine hauteur, puis dessous et dessus dans la bande du trou
      if (q.a0 < a0 - EPS) suivants.push({ a0: q.a0, a1: a0, b0: q.b0, b1: q.b1 });
      if (a1 < q.a1 - EPS) suivants.push({ a0: a1, a1: q.a1, b0: q.b0, b1: q.b1 });
      if (q.b0 < b0 - EPS) suivants.push({ a0, a1, b0: q.b0, b1: b0 });
      if (b1 < q.b1 - EPS) suivants.push({ a0, a1, b0: b1, b1: q.b1 });
    }
    restes = suivants;
  }
  return restes;
}

/** Boîte englobante d'une liste de boîtes (dans le plan, rotation comprise). */
export function englobante(bs: Boite[]): { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number } | null {
  if (!bs.length) return null;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const b of bs) {
    const pts: Point[] = b.polygone ?? coinsBoite(b);
    for (const [px, py] of pts) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
    z0 = Math.min(z0, b.z); z1 = Math.max(z1, b.z + b.h);
  }
  return { x0, y0, z0, x1, y1, z1 };
}

/** Coins d'une boîte dans le plan (rotation comprise). */
export function coinsBoite(b: Boite): Point[] {
  if (!b.rot) return [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.d], [b.x, b.y + b.d]];
  const cx = b.x + b.w / 2, cy = b.y + b.d / 2, c = Math.cos(b.rot), s = Math.sin(b.rot);
  // rotation three.js autour de y : (lx, lz) → (lx·c + lz·s, −lx·s + lz·c)
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]) => {
    const lx = (sx * b.w) / 2, lz = (sy * b.d) / 2;
    return [cx + lx * c + lz * s, cy - lx * s + lz * c] as Point;
  });
}
