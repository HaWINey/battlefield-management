/**
 * Dessin 3D des armoires de COIN (scene/coins.ts) : corps en L / pentagone / rectangle, façades qui s'ouvrent comme en
 * vrai (porte simple de l'aveugle, porte pliante en L du carrousel, porte à 45° de la diagonale), intérieur visible
 * une fois ouvert (caisson creux, plateaux tournants du carrousel, plateaux LeMans, paniers coulissants), comptoir en
 * diagonale, tablettes ouvertes arrondies.
 *
 * Les façades réutilisent le dessin des portes du moteur (portesShakerV2 en réaliste, traits en mode simple) sur une
 * « boîte fantôme » posée dans le repère de la face (un groupe tourné : la face d'une diagonale est à 45°).
 * ⚠️ Importe three.js : chargé seulement par moteur.ts (import différé).
 */

import * as THREE from "three";
import type { Boite } from "../build";
import type { Materiau, Point } from "../scene/schema";
import { contourPlan, facadesCoin, niveauxTablettes, plateauxCoin, pointCoin, COIN, type CoinResolu, type FacadeCoin } from "../scene/coins";
import { boiteArrondie } from "./geometrie";
import { mouvement, piecesCaisson, type BoitePlan, type Ouvrant } from "./ouvrants";

/** Façade construite par le moteur (portesShakerV2 ou traits). */
export interface FacadeMoteur { o: Ouvrant; groupe: THREE.Group; fond: THREE.Mesh | null; panneau?: THREE.Mesh | null }

export interface ContexteCoin3d {
  /** Groupe du moteur (vidage, pioche). */
  groupe: THREE.Group;
  materiau: (m: Materiau, zone?: string) => THREE.Material;
  realiste: boolean;
  /** Façades d'une boîte, posées dans `parent` (réaliste : portesShakerV2 ; simple : traits). */
  facades: (e: Boite, cle: string, parent: THREE.Group) => FacadeMoteur[];
  /** Matériau des traits d'arêtes (mode simple). */
  aretes?: THREE.LineBasicMaterial;
}

/** Ouvrant du coin, prêt à enregistrer : mouvement standard (angle, course) ou `anime` qui fait tout. */
export interface OuvrantCoin extends FacadeMoteur {
  angle: number;
  axe: "x" | "y" | "z";
  course: [number, number];
  /** Mouvement propre (porte pliante, plateaux qui suivent) ; renvoie vrai s'il remplace le mouvement standard. */
  anime?: (e: number) => boolean;
}

export interface Coin3d {
  /** Corps plein (caché dès qu'une façade s'ouvre). */
  corps: THREE.Object3D;
  /** Caisson creux et intérieur (construit à la première ouverture). */
  fabriquerCreux: () => THREE.Group;
  ouvrants: OuvrantCoin[];
}

const EP = 0.75;

function donnees(b: Boite, m: Materiau = b.m) {
  return { zone: b.zone, m, module: b.module, estMur: false };
}

/** Prisme vertical d'un contour du plan, de z0 à z1. */
function prisme(contour: Point[], z0: number, z1: number, mat: THREE.Material, b: Boite, m?: Materiau): THREE.Mesh {
  const forme = new THREE.Shape(contour.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(forme, { depth: z1 - z0, bevelEnabled: false });
  geo.rotateX(Math.PI / 2); // (x, y) du plan → (x, z) de three ; l'épaisseur descend
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, z1, 0);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData = donnees(b, m);
  return mesh;
}

/** Boîte du plan → maillage. */
function bloc(p: Pick<BoitePlan, "x" | "y" | "z" | "w" | "d" | "h">, mat: THREE.Material, b: Boite, realiste: boolean, m?: Materiau): THREE.Mesh {
  const geo = realiste ? boiteArrondie(p.w, p.h, p.d, 0.06) : new THREE.BoxGeometry(p.w, p.h, p.d);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(p.x + p.w / 2, p.z + p.h / 2, p.y + p.d / 2);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData = donnees(b, m);
  return mesh;
}

/** Rectangle du repère du coin (X0..X1, Y0..Y1) → boîte du plan. */
function rectCoin(c: CoinResolu, X0: number, X1: number, Y0: number, Y1: number, z0: number, z1: number) {
  const a = pointCoin(c.cadre, X0, Y0), q = pointCoin(c.cadre, X1, Y1);
  const x = Math.min(a[0], q[0]), y = Math.min(a[1], q[1]);
  return { x, y, w: Math.abs(q[0] - a[0]), d: Math.abs(q[1] - a[1]), z: z0, h: z1 - z0 };
}

/** Groupe posé sur une face p → q : x local le long de la face, z local = normale extérieure. */
function support(f: FacadeCoin): THREE.Group {
  const g = new THREE.Group();
  g.position.set(f.p[0], 0, f.p[1]);
  g.rotation.y = Math.atan2(-(f.q[1] - f.p[1]), f.q[0] - f.p[0]);
  return g;
}

/** Boîte fantôme d'une façade, dans le repère de son support (face « y+ » au plan y = 0). */
function fantome(c: CoinResolu, f: FacadeCoin, b: Boite): Boite {
  const L = Math.hypot(f.q[0] - f.p[0], f.q[1] - f.p[1]);
  return {
    k: c.niveau === "bas" ? "caisson" : "haut", x: 0, y: -c.D, z: f.z, w: L, d: c.D, h: f.h, m: c.m, zone: b.zone, module: b.module, face: "y+",
    portes: 1, tiroir: !!f.tiroir, ...(f.charniere ? { charniere: f.charniere } : {}),
  };
}

/** Déplace le pivot d'un groupe de porte (les pièces restent en place). */
function repivoter(g: THREE.Object3D, dz: number): void {
  g.position.z += dz;
  for (const ch of g.children) ch.position.z -= dz;
}

/** Construit une armoire de coin. `b` : la boîte qui porte `coin` (première jambe). */
export function construireCoin3d(ctx: ContexteCoin3d, b: Boite): Coin3d {
  const c = b.coin!;
  const M = ctx.materiau(c.m, b.zone);
  const cle = `${b.module ?? "_"}#coin`;
  const corps = new THREE.Group();
  const bas = c.niveau === "bas";
  const zCaisse = c.z + (bas ? COIN.plinthe : 0), zHaut = c.z + c.h;
  const ajouterAretes = (mesh: THREE.Mesh, parent: THREE.Object3D) => {
    if (ctx.realiste || !ctx.aretes) return;
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 30), ctx.aretes);
    l.position.copy(mesh.position); l.raycast = () => {};
    parent.add(l);
  };

  // ---------------------------------------------------------------- tablettes ouvertes : rien ne s'ouvre
  if (c.type === "tablettesOuvertes") {
    const contour = contourPlan(c);
    for (const zt of niveauxTablettes(c)) {
      const m = prisme(contour, zt, zt + EP, M, b);
      corps.add(m); ajouterAretes(m, corps);
    }
    // montant contre chaque mur (les tablettes y sont fixées)
    corps.add(bloc(rectCoin(c, 0, c.LA, 0, 0.5, c.z, zHaut), M, b, ctx.realiste));
    corps.add(bloc(rectCoin(c, 0, 0.5, 0, c.LB, c.z, zHaut), M, b, ctx.realiste));
    ctx.groupe.add(corps);
    return { corps, fabriquerCreux: () => new THREE.Group(), ouvrants: [] };
  }

  // ---------------------------------------------------------------- corps plein
  const contour = contourPlan(c);
  const caisse = prisme(contour, zCaisse, zHaut, M, b);
  corps.add(caisse); ajouterAretes(caisse, corps);
  if (bas) corps.add(prisme(contourPlan(c, 3), c.z, zCaisse, M, b));
  ctx.groupe.add(corps);
  // comptoir du triangle de la diagonale (les deux jambes : boîtes « comptoir » du build)
  if (c.type === "diagonale" && c.comptoir) {
    const tri = [pointCoin(c.cadre, c.D, c.D), pointCoin(c.cadre, c.LA, c.D), pointCoin(c.cadre, c.D, c.LB)];
    const m = prisme(tri, zHaut, zHaut + COIN.epaisseurComptoir, ctx.materiau("comptoir", b.zone), b, "comptoir");
    ctx.groupe.add(m); ajouterAretes(m, ctx.groupe);
  }

  // ---------------------------------------------------------------- façades
  const ouvrants: OuvrantCoin[] = [];
  /** Plateaux de l'intérieur : suivent la porte (rotation, sortie) ; posés à la construction du creux. */
  const etat: { e: number; plateaux: { g: THREE.Group; base: THREE.Vector3; tourne: number; sort: Point }[] } = { e: 0, plateaux: [] };
  const majPlateaux = () => {
    for (const p of etat.plateaux) {
      p.g.position.set(p.base.x + p.sort[0] * etat.e, p.base.y, p.base.z + p.sort[1] * etat.e);
      p.g.rotation.y = p.tourne * etat.e;
    }
  };
  const faces = facadesCoin(c);
  let premiere: OuvrantCoin | null = null;
  for (const f of faces) {
    const sup = support(f);
    ctx.groupe.add(sup);
    if (f.genre === "remplissage") {
      // panneau de remplissage : à fleur des portes
      if (ctx.realiste) {
        const L = Math.hypot(f.q[0] - f.p[0], f.q[1] - f.p[1]);
        const zb = f.z + (bas ? COIN.plinthe : 0.125), zt = f.z + f.h - 0.125;
        const m = new THREE.Mesh(boiteArrondie(L - 0.125, zt - zb, EP, 0.06), M);
        m.position.set(L / 2, (zb + zt) / 2, 0.06 + EP / 2);
        m.castShadow = true; m.receiveShadow = true; m.userData = donnees(b);
        sup.add(m);
      }
      continue;
    }
    const e = fantome(c, f, b);
    const fac = ctx.facades(e, `${cle}:${f.cle}`, sup);
    if (f.genre === "mort") {
      // panneau mort : l'air d'une porte, mais fixe et sans poignée
      const H = ctx.materiau("poignees", b.zone);
      for (const x of fac) {
        x.groupe.traverse((o) => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material === H || o.userData.poignee)) o.visible = false; o.userData.ouvrant = undefined; });
        if (x.panneau) x.panneau.visible = true;
      }
      continue;
    }
    if (f.replie && premiere) {
      // carrousel : le battant B se replie devant le battant A, puis les deux pivotent ensemble
      const a = premiere, x = fac.find((y) => y.o.genre === "porte");
      if (!x) continue;
      const angB = mouvement(e, x.o).angle * 0.9;
      repivoter(x.groupe, EP);
      ctx.groupe.updateMatrixWorld(true);
      a.groupe.attach(sup);
      sup.traverse((o) => { if (o.userData.ouvrant) o.userData.ouvrant = a.o.id; });
      const fondB = x.fond, panneauB = x.panneau ?? null;
      const ancien = a.anime;
      a.anime = (k) => {
        x.groupe.rotation.y = angB * k;
        if (fondB) fondB.visible = k === 0;
        if (panneauB) panneauB.visible = k > 0;
        ancien?.(k);
        return false;
      };
      continue;
    }
    for (const x of fac) {
      const mv = mouvement(e, x.o);
      const ov: OuvrantCoin = { ...x, angle: mv.angle, axe: mv.axe, course: mv.course, anime: (k) => { etat.e = k; majPlateaux(); return false; } };
      if (x.o.genre === "porte" && !premiere) premiere = ov;
      ouvrants.push(ov);
    }
  }

  // ---------------------------------------------------------------- creux et intérieur
  const fabriquerCreux = (): THREE.Group => {
    const g = new THREE.Group();
    const R = ctx.realiste;
    if (c.type === "aveugle") {
      for (const p of piecesCaisson(b)) g.add(bloc(p, M, b, R));
    } else {
      // dessous, dessus, dos contre les deux murs, bouts des deux jambes, coup-de-pied
      g.add(prisme(contourPlan(c), zCaisse, zCaisse + EP, M, b));
      g.add(prisme(contourPlan(c), zHaut - EP, zHaut, M, b));
      if (bas) g.add(prisme(contourPlan(c, 3), c.z, zCaisse, M, b));
      g.add(bloc(rectCoin(c, 0, c.LA, 0, 0.5, zCaisse, zHaut), M, b, R));
      g.add(bloc(rectCoin(c, 0, 0.5, 0, c.LB, zCaisse, zHaut), M, b, R));
      g.add(bloc(rectCoin(c, c.LA - EP, c.LA, 0, c.D, zCaisse, zHaut), M, b, R));
      g.add(bloc(rectCoin(c, 0, c.D, c.LB - EP, c.LB, zCaisse, zHaut), M, b, R));
      if (c.type === "diagonale") {
        const zm = (zCaisse + zHaut) / 2;
        g.add(prisme(contourPlan(c, 1), zm, zm + EP, M, b));
      }
    }
    // plateaux
    const blanc = ctx.materiau("blanc", b.zone), inox = ctx.materiau("inox", b.zone);
    etat.plateaux = [];
    const plateaux = plateauxCoin(c);
    if (plateaux.some((p) => p.genre === "carrousel")) {
      const p0 = plateaux[0];
      const poteau = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, c.h - (zCaisse - c.z) - 1, 16), inox);
      poteau.position.set(p0.centre[0], (zCaisse + zHaut) / 2, p0.centre[1]);
      poteau.userData = donnees(b, "inox");
      g.add(poteau);
    }
    for (const p of plateaux) {
      const pg = new THREE.Group();
      const base = new THREE.Vector3(p.centre[0], 0, p.centre[1]);
      pg.position.copy(base);
      if (p.genre === "carrousel") {
        // disque à pointe coupée : la coupe (90°) regarde la porte
        const dir: Point = [Math.cos(p.angle), Math.sin(p.angle)];
        const phi = Math.atan2(dir[0], dir[1]);
        const geo = new THREE.CylinderGeometry(p.rx, p.rx, 0.6, 48, 1, false, phi + Math.PI / 4, (3 * Math.PI) / 2);
        const m = new THREE.Mesh(geo, blanc);
        m.position.y = p.z + 0.3;
        m.castShadow = true; m.receiveShadow = true; m.userData = donnees(b, "blanc");
        pg.add(m);
        // rebord
        const deuxFaces = blanc.clone();
        deuxFaces.side = THREE.DoubleSide;
        const rebord = new THREE.Mesh(new THREE.CylinderGeometry(p.rx, p.rx, 1.6, 48, 1, true, phi + Math.PI / 4, (3 * Math.PI) / 2), deuxFaces);
        rebord.position.y = p.z + 0.8; rebord.userData = donnees(b, "blanc");
        pg.add(rebord);
      } else if (p.genre === "leMans") {
        // plateau en haricot (ellipse aplatie) sur son bras chromé
        const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.6, 40), blanc);
        m.scale.set(p.rx, 1, p.ry);
        m.rotation.y = -p.angle;
        m.position.y = p.z + 0.3;
        m.castShadow = true; m.receiveShadow = true; m.userData = donnees(b, "blanc");
        pg.add(m);
        const bord = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 40), inox);
        bord.scale.set(p.rx, p.ry, 1); bord.rotation.x = Math.PI / 2; bord.rotation.z = p.angle;
        bord.position.y = p.z + 1.4; bord.userData = donnees(b, "inox");
        pg.add(bord);
      } else {
        // panier : fond et quatre côtés de broche (inox)
        const L = p.rx * 2, P = p.ry * 2, H = 4, e = 0.15;
        const boite = new THREE.Group();
        const piece = (w: number, h: number, d: number, x: number, y: number, z: number) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), inox);
          m.position.set(x, y, z); m.userData = donnees(b, "inox"); boite.add(m);
        };
        piece(L, e, P, 0, p.z, 0);
        piece(L, H, e, 0, p.z + H / 2, -P / 2); piece(L, H, e, 0, p.z + H / 2, P / 2);
        piece(e, H, P, -L / 2, p.z + H / 2, 0); piece(e, H, P, L / 2, p.z + H / 2, 0);
        boite.rotation.y = -p.angle;
        pg.add(boite);
      }
      g.add(pg);
      etat.plateaux.push({ g: pg, base, tourne: p.tourne, sort: p.sort });
    }
    majPlateaux();
    return g;
  };
  return { corps, fabriquerCreux, ouvrants };
}
