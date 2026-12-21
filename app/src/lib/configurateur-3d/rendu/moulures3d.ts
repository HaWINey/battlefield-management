/**
 * Moulures en 3D (temps réel et image réaliste) : profils crédibles extrudés le long des armoires et des murs, coins
 * en onglet, et pièces (corbeaux, pilastres, panneaux de fin, cantonnière). Les tracés et les pièces viennent de
 * scene/moulures.ts (module pur) ; ici seulement la géométrie three.js.
 *
 * Plan → three : (x, y, z) du plan → (x, z, y). Profils en pouces : a = vers l'extérieur, b = selon `epaisseur` du
 * tracé (vers le haut, ou la normale du mur pour un cadrage). Normales explicites (arêtes vives, courbes lissées) ;
 * UV en pouces (le grain du bois garde sa taille).
 *
 * ⚠️ Importe three.js : chargé seulement par le moteur (rendu/moteur.ts).
 */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Materiau } from "../scene/schema";
import type { Moulures, PieceMoulure, TraceMoulure, V3 } from "../scene/moulures";

type P2 = [number, number];

// ------------------------------------------------------------------ profils (a, b), sens antihoraire

function arc(cx: number, cy: number, r: number, de: number, a: number, n = 8): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = ((de + ((a - de) * i) / n) * Math.PI) / 180;
    out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
  return out;
}
function bezier(p0: P2, p1: P2, p2: P2, p3: P2, n = 10): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
  }
  return out;
}
function nettoyer(pts: P2[]): P2[] {
  const out: P2[] = [];
  for (const p of pts) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 1e-4) out.push(p);
  if (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-4) out.pop();
  // sens antihoraire
  let aire = 0;
  for (let i = 0; i < out.length; i++) { const p = out[i], q = out[(i + 1) % out.length]; aire += p[0] * q[1] - q[0] * p[1]; }
  return aire < 0 ? out.reverse() : out;
}

/** Couronne : talon, gorge (creux), quart-de-rond, listel ; `h` = hauteur, `saillie` = avancée, posée à `base`. */
function profilCouronne(h: number, saillie: number, base = 0): P2[] {
  // profil nominal de 3,5 po de haut et 2,85 po de saillie, mis à l'échelle (le dos reste à -0,75 po)
  const nominal: P2[] = [
    [0.4, 0], [0.4, 0.35], ...arc(1.6, 0.35, 1.2, 180, 90), ...arc(1.6, 2.6, 1.05, -90, 0), [2.65, 3.05], [2.85, 3.05], [2.85, 3.5],
  ];
  const ka = saillie / 2.85, kb = h / 3.5;
  return [[-0.75, base], ...nominal.map(([a, b]) => [a * ka, base + b * kb] as P2), [-0.75, base + h]];
}

function profilsTrace(t: TraceMoulure): P2[][] {
  switch (t.genre) {
    case "couronne": {
      if (t.style === "simple") return [profilCouronne(3.5, 2.85)];
      if (t.style === "etagee") {
        // frise plate (2,25 po) + baguette, puis grande couronne au-dessus
        return [[[-0.75, 0], [0.75, 0], [0.75, 1.75], ...arc(0.75, 2.0, 0.25, -90, 90, 6), [0.75, 2.25], [-0.75, 2.25]], profilCouronne(3.75, 3.6, 2.25)];
      }
      // jusqu'au plafond : bande de remplissage affleurante, couronne au plafond
      const H = t.hauteur ?? 3.5, hc = Math.min(3.5, H);
      const out: P2[][] = [profilCouronne(hc, 2.85, H - hc)];
      if (H - hc > 0.05) out.unshift([[-0.75, 0], [0, 0], [0, H - hc], [-0.75, H - hc]]);
      return out;
    }
    case "cacheLumiere":
      if (t.style === "plat") return [[[-0.75, -1.5], [0, -1.5], [0, 0], [-0.75, 0]]];
      return [[[-0.75, -2.1], [0.15, -2.1], ...arc(0.15, -1.75, 0.35, -90, 0, 5), [0.5, -1.4], ...arc(0.9, -0.9, 0.64, 220, 180, 5).slice(1), [0.26, -0.5], [0.26, 0], [-0.75, 0]]];
    case "plinthe":
      switch (t.style) {
        case "plate3": return [[[0, 0], [0.5, 0], [0.5, 2.85], [0.38, 3], [0, 3]]];
        case "moderne4": return [[[0, 0], [0.5, 0], [0.5, 3.6], ...arc(0.1, 3.6, 0.4, 0, 90, 6), [0, 4]]];
        case "colonial5": return [[[0, 0], [0.6, 0], [0.6, 4.1], ...arc(0.6, 4.45, 0.35, 270, 180, 6), [0.25, 4.6], ...arc(0, 4.6, 0.25, 0, 90, 5), [0, 4.85]]];
        default: return [[[0, 0], [0.75, 0], [0.75, 5.9], [0.65, 6], [0, 6]]];
      }
    case "cadrage":
      switch (t.style) {
        case "plats": return [[[0, 0], [2.5, 0], [2.5, 0.5], [0, 0.5]]];
        case "biseautes": return [[[0, 0], [2.75, 0], [2.75, 0.55], [2.55, 0.7], [0.15, 0.45], [0, 0.35]]];
        default:
          // colonial : bande extérieure, doucine, baguette contre l'ouverture
          return [[[0, 0], [3.25, 0], [3.25, 0.8], [2.85, 0.8], [2.85, 0.65], ...bezier([2.85, 0.65], [2.2, 0.65], [1.6, 0.3], [0.9, 0.35], 8).slice(1),
            ...arc(0.45, 0.35, 0.45, 0, 180, 8).slice(1)]];
      }
  }
}

// ------------------------------------------------------------------ extrusion le long d'un chemin

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Plan (x, y, z) → three (x, z, y). */
const T = (p: V3): [number, number, number] => [p[0], p[2], p[1]];

class Tampon {
  pos: number[] = []; nor: number[] = []; uv: number[] = [];
  /** Triangle (plan) avec sa normale voulue : l'ordre des sommets est corrigé pour qu'il regarde du bon côté. */
  tri(p: V3[], n: V3[], uv: P2[]): void {
    const tp = p.map(T), tn = n.map(T);
    const e1 = [tp[1][0] - tp[0][0], tp[1][1] - tp[0][1], tp[1][2] - tp[0][2]], e2 = [tp[2][0] - tp[0][0], tp[2][1] - tp[0][1], tp[2][2] - tp[0][2]];
    const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const m = [tn[0][0] + tn[1][0] + tn[2][0], tn[0][1] + tn[1][1] + tn[2][1], tn[0][2] + tn[1][2] + tn[2][2]];
    const ordre = f[0] * m[0] + f[1] * m[1] + f[2] * m[2] >= 0 ? [0, 1, 2] : [0, 2, 1];
    for (const i of ordre) { this.pos.push(...tp[i]); this.nor.push(...tn[i]); this.uv.push(uv[i][0], uv[i][1]); }
  }
  geometrie(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

/** Normales 2D du profil par sommet et par arête (arêtes vives au-delà de 35°). */
function normalesProfil(pr: P2[]): { arete: P2[]; lisse: (P2 | null)[] } {
  const n = pr.length;
  const arete: P2[] = pr.map((p, j) => {
    const q = pr[(j + 1) % n];
    const e: P2 = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(e[0], e[1]) || 1;
    return [e[1] / l, -e[0] / l];
  });
  const lisse = pr.map((_, j) => {
    const a = arete[(j - 1 + n) % n], b = arete[j];
    if (a[0] * b[0] + a[1] * b[1] < Math.cos((35 * Math.PI) / 180)) return null;
    const m: P2 = [a[0] + b[0], a[1] + b[1]], l = Math.hypot(m[0], m[1]) || 1;
    return [m[0] / l, m[1] / l] as P2;
  });
  return { arete, lisse };
}

/**
 * Extrusion d'un profil le long d'un chemin plan (perpendiculaire à B) : un tampon par segment (cache par mur),
 * onglets aux coins, bouts fermés. A = B × D (extérieur).
 */
function extruder(chemin: V3[], B: V3, profil: P2[], tampons: Tampon[]): void {
  const pr = nettoyer(profil);
  if (pr.length < 3 || chemin.length < 2) return;
  const { arete, lisse } = normalesProfil(pr);
  const N = chemin.length;
  const D: V3[] = [], A: V3[] = [];
  for (let i = 0; i < N - 1; i++) { D.push(unit(sub(chemin[i + 1], chemin[i]))); A.push(unit(cross(B, D[i]))); }
  // décalage de l'onglet à chaque sommet
  const onglet = (k: number): V3 => {
    if (k === 0) return A[0];
    if (k === N - 1) return A[N - 2];
    const m = unit(add(A[k - 1], A[k]));
    const c = dot3(m, A[k]);
    return mul(m, 1 / Math.max(0.3, c));
  };
  const perim: number[] = [0];
  for (let j = 1; j <= pr.length; j++) perim.push(perim[j - 1] + Math.hypot(pr[j % pr.length][0] - pr[j - 1][0], pr[j % pr.length][1] - pr[j - 1][1]));
  let dist = 0;
  for (let i = 0; i < N - 1; i++) {
    const t = new Tampon();
    const m0 = onglet(i), m1 = onglet(i + 1);
    const L = Math.hypot(...sub(chemin[i + 1], chemin[i]));
    const P = (k: 0 | 1, j: number): V3 => { const [a, b] = pr[j % pr.length]; return add(add(k ? chemin[i + 1] : chemin[i], mul(k ? m1 : m0, a)), mul(B, b)); };
    const nor = (j: number, arj: number): V3 => { const v = lisse[j % pr.length] ?? arete[arj]; return unit(add(mul(A[i], v[0]), mul(B, v[1]))); };
    for (let j = 0; j < pr.length; j++) {
      const j1 = (j + 1) % pr.length;
      const n0 = nor(j, j), n1 = nor(j1, j);
      const u0 = dist, u1 = dist + L, v0 = perim[j], v1 = perim[j + 1];
      t.tri([P(0, j), P(0, j1), P(1, j1)], [n0, n1, n1], [[u0, v0], [u0, v1], [u1, v1]]);
      t.tri([P(0, j), P(1, j1), P(1, j)], [n0, n1, n0], [[u0, v0], [u1, v1], [u1, v0]]);
    }
    // bouts du chemin : fermés
    const tris = THREE.ShapeUtils.triangulateShape(pr.map(([a, b]) => new THREE.Vector2(a, b)), []);
    for (const [k, fin] of [[0, i === 0], [1, i === N - 2]] as const) {
      if (!fin) continue;
      const n = k ? D[i] : mul(D[i], -1);
      for (const [a, b, c] of tris) t.tri([P(k, a), P(k, b), P(k, c)], [n, n, n], [pr[a], pr[b], pr[c]]);
    }
    tampons.push(t);
    dist += L;
  }
}

// ------------------------------------------------------------------ pièces

/** Boîte dans le repère d'une pièce : s le long de u, t le long de n, z en hauteur. */
function boite(p: PieceMoulure, s0: number, s1: number, t0: number, t1: number, z0: number, z1: number): THREE.BufferGeometry {
  const w = s1 - s0, d = t1 - t0, h = z1 - z0;
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]); }
  const cs = (s0 + s1) / 2, ct = (t0 + t1) / 2;
  const c: V3 = [p.o[0] + p.u[0] * cs + p.n[0] * ct, p.o[1] + p.u[1] * cs + p.n[1] * ct, (z0 + z1) / 2];
  g.rotateY(Math.atan2(-p.u[1], p.u[0]));
  g.translate(...T(c));
  return g;
}

/** Profil (a = saillie selon n, b = hauteur) extrudé sur la largeur de la pièce (le long de u). */
function extruderPiece(p: PieceMoulure, s0: number, s1: number, profil: P2[], zRef: number): Tampon[] {
  const out: Tampon[] = [];
  const u: V3 = [p.u[0], p.u[1], 0], n: V3 = [p.n[0], p.n[1], 0];
  const debut: V3 = [p.o[0] + p.u[0] * s0, p.o[1] + p.u[1] * s0, zRef], fin: V3 = [p.o[0] + p.u[0] * s1, p.o[1] + p.u[1] * s1, zRef];
  // A = haut × D doit valoir n : sinon on parcourt la largeur à l'envers
  const chemin = dot3(cross([0, 0, 1], u), n) >= 0 ? [debut, fin] : [fin, debut];
  extruder(chemin, [0, 0, 1], profil, out);
  return out;
}

function profilsCorbeau(style: string, S: number, H: number): P2[][] {
  if (style === "droits") return [[[0, -H], [0, 0], [S, 0], [S, -1.25], [1.75, -H]]];
  if (style === "equerres") {
    const e = 0.25;
    const L: P2[] = [[0, -H], [0, 0], [S, 0], [S, -e], [e, -e], [e, -H]];
    // jambe de force en diagonale
    const a: P2 = [e, -H + 1.5], b: P2 = [S - 1.5, -e];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), nx = (-dy / l) * 0.3, ny = (dx / l) * 0.3;
    return [L, [a, b, [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]]];
  }
  // à volutes : plaque du dessus, courbe en S, enroulement du bas
  const r = 1.3;
  return [[[0, 0], [S, 0], [S, -1.1], ...bezier([S, -1.1], [S - 1.2, -1.1 - H * 0.45], [2 * r + 2.6, -H + r + H * 0.2], [2 * r, -H + r], 12).slice(1),
    ...arc(r, -H + r, r, 0, -180, 10).slice(1), [0, -H + r]]];
}

function tamponsPiece(p: PieceMoulure): { geos: THREE.BufferGeometry[]; tampons: Tampon[] } {
  const geos: THREE.BufferGeometry[] = [], tampons: Tampon[] = [];
  if (p.genre === "corbeau") {
    for (const pr of profilsCorbeau(p.style, p.saillie, p.z1 - p.z0)) tampons.push(...extruderPiece(p, 0, p.largeur, pr, p.z1));
  } else if (p.genre === "pilastre") {
    const W = p.largeur;
    geos.push(boite(p, -0.375, W + 0.375, 0, p.saillie + 0.5, p.z0, p.z0 + 4.5));
    geos.push(boite(p, 0, W, 0, p.saillie, p.z0 + 4.5, p.z1 - 2.75));
    // cannelures : deux baguettes en saillie qui dessinent trois creux
    for (const s of [W / 3, (2 * W) / 3]) geos.push(boite(p, s - 0.2, s + 0.2, p.saillie, p.saillie + 0.15, p.z0 + 6, p.z1 - 4.25));
    geos.push(boite(p, -0.25, W + 0.25, 0, p.saillie + 0.35, p.z1 - 2.75, p.z1 - 1.25));
    geos.push(boite(p, -0.5, W + 0.5, 0, p.saillie + 0.6, p.z1 - 1.25, p.z1));
  } else if (p.genre === "panneauFin") {
    const L = p.largeur, e = p.surPanneau ? 0 : p.saillie;
    if (!p.surPanneau) geos.push(boite(p, 0, L, 0, e, p.z0, p.z1));
    if (p.style === "shaker") {
      const f = 2.5, r = 0.25, zb = p.bas ? p.z0 + 4 : p.z0;
      geos.push(boite(p, 0, f, e, e + r, zb, p.z1), boite(p, L - f, L, e, e + r, zb, p.z1));
      geos.push(boite(p, f, L - f, e, e + r, p.z1 - f, p.z1), boite(p, f, L - f, e, e + r, zb, zb + f));
    }
  } else if (p.genre === "cantonniere") {
    const W = p.largeur, e = 0.75, h = p.z1 - p.z0;
    const forme = new THREE.Shape();
    forme.moveTo(0, h);
    forme.lineTo(W, h);
    forme.lineTo(W, 0);
    if (p.style === "arquee") {
      // bas en arc : 7 po aux bouts, 3,5 po au milieu
      const fl = h - 3.5;
      for (let i = 1; i < 24; i++) { const x = W - (W * i) / 24; forme.lineTo(x, fl * Math.sin((Math.PI * (W - x)) / W) ** 0.8); }
    }
    forme.lineTo(0, 0);
    forme.closePath();
    const g = new THREE.ExtrudeGeometry(forme, { depth: e, bevelEnabled: false, curveSegments: 1 });
    // repère : x = u, y = haut, z = n (u × haut = rot90(u) = normale du mur)
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(p.u[0], 0, p.u[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(p.n[0], 0, p.n[1]));
    if (m.determinant() < 0) g.scale(1, 1, -1).translate(0, 0, e);
    g.applyMatrix4(m);
    const o: V3 = [p.o[0] + p.n[0] * (p.saillie - e), p.o[1] + p.n[1] * (p.saillie - e), p.z0];
    g.translate(...T(o));
    geos.push(g.index ? g.toNonIndexed() : g);
    // dessus : tablette du mur au devant des armoires
    geos.push(boite(p, 0, W, 0, p.saillie, p.z1 - e, p.z1));
  }
  return { geos, tampons };
}

// ------------------------------------------------------------------ assemblage

export interface Moulures3d {
  /** Maillages ajoutés au groupe de la scène. */
  maillages: THREE.Mesh[];
  /** Maillages posés sur un mur (plinthes, cadrages) : cachés avec lui en mode « auto ». */
  parMur: { mesh: THREE.Mesh; mur: string }[];
}

/**
 * Maillages des moulures. `materiau` : celui du moteur (finis, textures). `murs` : mode des murs (« caches » : ni
 * plinthes ni cadrages ; « coupes » : pas de cadrages).
 */
export function construireMoulures3d(m: Moulures, materiau: (mat: Materiau) => THREE.Material, murs: string): Moulures3d {
  const maillages: THREE.Mesh[] = [], parMur: Moulures3d["parMur"] = [];
  const poser = (geo: THREE.BufferGeometry | null, mat: Materiau, genre: string, mur?: string) => {
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, materiau(mat));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { m: mat, module: `moulures:${genre}`, estMur: false, k: "boite" };
    maillages.push(mesh);
    if (mur) parMur.push({ mesh, mur });
  };
  for (const t of m.traces) {
    if ((t.genre === "plinthe" || t.genre === "cadrage") && murs === "caches") continue;
    if (t.genre === "cadrage" && murs === "coupes") continue;
    const profils = profilsTrace(t);
    if (t.murs) {
      // un maillage par segment (par mur), tous profils confondus
      const parSeg: Tampon[][] = [];
      for (const pr of profils) { const ts: Tampon[] = []; extruder(t.chemin, t.epaisseur, pr, ts); ts.forEach((x, i) => (parSeg[i] ??= []).push(x)); }
      parSeg.forEach((ts, i) => {
        const g = mergeGeometries(ts.map((x) => x.geometrie()).filter((x): x is THREE.BufferGeometry => !!x));
        poser(g, t.materiau, t.genre, t.murs![i]);
      });
    } else {
      const ts: Tampon[] = [];
      for (const pr of profils) extruder(t.chemin, t.epaisseur, pr, ts);
      const gs = ts.map((x) => x.geometrie()).filter((x): x is THREE.BufferGeometry => !!x);
      poser(gs.length ? mergeGeometries(gs) : null, t.materiau, t.genre);
    }
  }
  for (const p of m.pieces) {
    const { geos, tampons } = tamponsPiece(p);
    const gs = [...geos.map((g) => (g.index ? g.toNonIndexed() : g)), ...tampons.map((x) => x.geometrie()).filter((x): x is THREE.BufferGeometry => !!x)];
    // attributs communs (position, normal, uv) seulement
    for (const g of gs) for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
    for (const g of gs) g.clearGroups();
    poser(gs.length ? mergeGeometries(gs) : null, p.materiau, p.genre);
  }
  return { maillages, parMur };
}
