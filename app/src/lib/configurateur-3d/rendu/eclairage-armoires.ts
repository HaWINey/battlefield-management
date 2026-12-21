/**
 * Rendu de l'éclairage sous et dans les armoires (L1 à L5), appelé par rendu/eclairage.ts (mode réaliste seulement).
 *
 *  - Sous les hauts : ruban (bande mince, rendu d'origine), rondelles (petits disques métal + lentille), barre linéaire
 *    (profilé d'aluminium + diffuseur). Une RectAreaLight par suite d'armoires (les plus longues d'abord, `maxDel` au plus) :
 *    les rondelles d'une suite partagent la même lumière (regroupement), seules leurs lentilles brillent.
 *  - Corniche : bande sur le dessus des armoires du haut + RectAreaLight vers le plafond.
 *  - Plinthe lumineuse : bande sous la caisse des bas (au-dessus du coup-de-pied en retrait) + RectAreaLight vers le sol.
 *  - Armoires vitrées : panneau lumineux derrière la vitre le soir (devant le fond sombre des portes ; aucune lumière de plus), caché quand l'armoire est
 *    ouverte (le caisson creux a alors sa propre bande : bandeInterieure, aussi pour les tiroirs).
 * Le jour, les luminaires (rondelles, barre) se voient éteints ; rien n'éclaire. Température : COULEURS_DEL.
 * ⚠️ Importe three.js : à charger seulement par import différé (comme moteur.ts).
 */

import * as THREE from "three";
import type { Boite } from "../build";
import {
  armoiresVitrees, comptoirSous, COULEURS_DEL, positionsRondelles, suitesCorniche, suitesPlinthe, suitesSousHauts,
  type EclairageArmoires, type SuiteArmoires,
} from "../scene/eclairage-armoires";
import { repereFace } from "./ouvrants";

export interface OptionsDelArmoires {
  e: EclairageArmoires;
  plafond: number;
  /** Intensité des DEL sous les hauts (0 = éteintes : le jour). */
  intensite: number;
  soir: boolean;
  /** RectAreaLight au plus sous les hauts (corniche et plinthe : la moitié chacune, au moins 1). */
  maxDel: number;
}

const COEF_INTENSITE = { ruban: 1, rondelles: 0.8, barre: 1.15, corniche: 0.6, plinthe: 0.45 } as const;
const PLINTHE = 4;

/** Position (three.js) d'un point de suite : u le long, t en travers (depuis la face, + = vers la pièce), y = hauteur. */
function point(r: SuiteArmoires, u: number, t: number, y: number): THREE.Vector3 {
  const n = r.pos + r.out * t;
  return r.axe === "z" ? new THREE.Vector3(u, y, n) : new THREE.Vector3(n, y, u);
}

function rectLumiere(couleur: number, intensite: number, L: number, larg: number, p: THREE.Vector3, axe: "x" | "z", versLeHaut: boolean): THREE.RectAreaLight {
  const lum = new THREE.RectAreaLight(couleur, intensite, L, larg);
  lum.position.copy(p);
  // émet le long de son −z local : tourné vers le bas (−π/2) ou le haut (+π/2) ; sa largeur suit la suite
  lum.rotation.set(versLeHaut ? Math.PI / 2 : -Math.PI / 2, axe === "x" ? Math.PI / 2 : 0, 0, "YXZ");
  return lum;
}

const sansPioche = (m: THREE.Object3D) => { m.raycast = () => {}; return m; };

/** Dessus du comptoir sous une suite (le plus haut des comptoirs sous ses armoires), null s'il n'y en a pas. */
function dessusSous(r: SuiteArmoires, boites: Boite[]): number | null {
  let top: number | null = null;
  for (const b of boites) {
    if (b.k !== "haut" || b.z !== r.z) continue;
    const s0 = r.axe === "x" ? b.y : b.x, s1 = s0 + (r.axe === "x" ? b.d : b.w);
    if (s1 <= r.start + 0.1 || s0 >= r.start + r.len - 0.1) continue;
    const t = comptoirSous(b, boites);
    if (t !== null) top = Math.max(top ?? -Infinity, t);
  }
  return top;
}

/**
 * Tache de lumière sur le comptoir sous une suite (dégradé additif, du mur vers l'avant), en remplacement d'une
 * RectAreaLight quand le budget est atteint. Rondelles : une tache par rondelle.
 */
function tacheComptoir(r: SuiteArmoires, L: number, top: number, couleur: number, rondelles: boolean): THREE.Object3D {
  const P = Math.max(6, r.prof + 8);
  const W = 64, H = 32, cv = typeof document !== "undefined" ? document.createElement("canvas") : null;
  const g = new THREE.Group();
  if (!cv) return g;
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  if (!ctx) return g;
  const img = ctx.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = Math.abs(i / (W - 1) - 0.5) * 2, t = j / (H - 1); // t : 0 au mur, 1 à l'avant
    const lisse = (x: number) => x * x * (3 - 2 * x);
    const bout = rondelles ? lisse(Math.max(0, 1 - a)) : lisse(Math.min(1, (1 - a) * 2.5));
    const k = bout * Math.exp(-2.8 * t) * 0.38;
    const o = (j * W + i) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = Math.round(255 * Math.min(1, k));
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(couleur).multiplyScalar(0.55), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const morceaux = rondelles ? positionsRondelles(r.len).map((s) => ({ u: r.start + s, l: 16 })) : [{ u: r.start + r.len / 2, l: L }];
  for (const m of morceaux) {
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(m.l, P), mat);
    pl.rotation.x = -Math.PI / 2;
    // repère du plan : x le long, y en travers ; v = 0 (mur) en haut de la texture
    const centre = point(r, m.u, -r.prof + P / 2, top + 0.05);
    pl.position.copy(centre);
    if (r.axe === "x") pl.rotation.z = r.out > 0 ? Math.PI / 2 : -Math.PI / 2;
    else pl.rotation.z = r.out > 0 ? 0 : Math.PI;
    pl.renderOrder = 2;
    g.add(pl);
  }
  return g;
}

/**
 * Construit luminaires et lumières dans `groupe`. Renvoie les panneaux des armoires vitrées (à cacher quand l'armoire
 * est ouverte), indexés par leur boîte.
 */
export function construireDelArmoires(groupe: THREE.Group, boites: Boite[], o: OptionsDelArmoires): Map<Boite, THREE.Mesh> {
  const { e, soir } = o;
  const allume = o.intensite > 0;
  const c = COULEURS_DEL[e.kelvin];
  const matBande = new THREE.MeshBasicMaterial({ color: new THREE.Color(c.bande).multiplyScalar(soir ? 2.2 : 1.4) });
  const matEteint = new THREE.MeshStandardMaterial({ color: 0xe8e6e1, roughness: 0.35 });
  const matMetal = new THREE.MeshStandardMaterial({ color: 0xbfc2c4, roughness: 0.32, metalness: 0.85 });
  const lentille = allume ? matBande : matEteint;

  // ---------------------------------------------------------------- sous les armoires du haut
  if (e.sousHauts !== "aucun") {
    const toutes = suitesSousHauts(boites);
    const eclairees = new Set([...toutes].sort((a, b) => b.len - a.len).slice(0, o.maxDel));
    for (const r of toutes) {
      const L = Math.max(4, r.len - 3), u = r.start + r.len / 2;
      if (e.sousHauts === "ruban") {
        // rendu d'origine : bande 2,5 po derrière la face, sous le caisson, seulement allumée (éteinte = invisible) ;
        // TOUTES les suites ont leur bande (avant : seulement celles qui avaient une lumière, d'où des armoires sans DEL)
        if (!allume) continue;
        const p = point(r, u, -2.5, r.z - 0.2);
        const bande = new THREE.Mesh(r.axe === "z" ? new THREE.BoxGeometry(L, 0.25, 0.6) : new THREE.BoxGeometry(0.6, 0.25, L), matBande);
        bande.position.copy(p);
        groupe.add(sansPioche(bande));
      } else if (e.sousHauts === "barre") {
        const p = point(r, u, -2.2, r.z - 0.35);
        const corps = new THREE.Mesh(r.axe === "z" ? new THREE.BoxGeometry(L, 0.6, 1.1) : new THREE.BoxGeometry(1.1, 0.6, L), matMetal);
        corps.position.copy(p);
        const diff = new THREE.Mesh(r.axe === "z" ? new THREE.BoxGeometry(L - 0.4, 0.1, 0.7) : new THREE.BoxGeometry(0.7, 0.1, L - 0.4), lentille);
        diff.position.copy(p).add(new THREE.Vector3(0, -0.32, 0));
        groupe.add(sansPioche(corps), sansPioche(diff));
      } else {
        // rondelles : disque de métal de 2,6 po, lentille de 2 po vers le bas, une aux ~18 po
        for (const s of positionsRondelles(r.len)) {
          const p = point(r, r.start + s, -3.5, r.z - 0.25);
          const disque = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.45, 24), matMetal);
          disque.position.copy(p);
          const len = new THREE.Mesh(new THREE.CircleGeometry(1.0, 20), lentille);
          len.rotation.x = Math.PI / 2;
          len.position.copy(p).add(new THREE.Vector3(0, -0.24, 0));
          groupe.add(sansPioche(disque), sansPioche(len));
        }
      }
      if (allume && eclairees.has(r)) {
        const t = e.sousHauts === "rondelles" ? -3.5 : e.sousHauts === "barre" ? -2.2 : -2.5;
        const p = point(r, u, t, r.z - (e.sousHauts === "barre" ? 0.75 : 0.5));
        groupe.add(rectLumiere(c.lumiere, o.intensite * COEF_INTENSITE[e.sousHauts], L, e.sousHauts === "barre" ? 1.4 : 1.2, p, r.axe, false));
      } else if (allume && o.soir) {
        // au-delà du budget de lumières (cellulaire : 2) : tache lumineuse peinte sur le comptoir (aucun coût par
        // pixel), pour que chaque armoire éclairée le soit aussi, quel que soit l'appareil
        const top = dessusSous(r, boites);
        if (top !== null) groupe.add(sansPioche(tacheComptoir(r, L, top, c.lumiere, e.sousHauts === "rondelles")));
      }
    }
  }
  if (!allume) return new Map();
  const budget = Math.max(1, Math.floor(o.maxDel / 2));

  // ---------------------------------------------------------------- corniche (au-dessus des hauts)
  if (e.corniche) {
    const rs = suitesCorniche(boites, o.plafond);
    const eclairees = new Set([...rs].sort((a, b) => b.len - a.len).slice(0, budget));
    for (const r of rs) {
      const L = Math.max(4, r.len - 2), u = r.start + r.len / 2;
      const p = point(r, u, -1.5, r.haut + 0.15);
      const bande = new THREE.Mesh(r.axe === "z" ? new THREE.BoxGeometry(L, 0.3, 0.6) : new THREE.BoxGeometry(0.6, 0.3, L), matBande);
      bande.position.copy(p);
      groupe.add(sansPioche(bande));
      if (eclairees.has(r)) groupe.add(rectLumiere(c.lumiere, o.intensite * COEF_INTENSITE.corniche, L, 2, point(r, u, -1.5, r.haut + 0.5), r.axe, true));
    }
  }

  // ---------------------------------------------------------------- plinthe lumineuse (sous la caisse des bas)
  if (e.plinthe) {
    const rs = suitesPlinthe(boites);
    const eclairees = new Set([...rs].sort((a, b) => b.len - a.len).slice(0, budget));
    for (const r of rs) {
      const L = Math.max(4, r.len - 2), u = r.start + r.len / 2;
      const p = point(r, u, -1.2, PLINTHE - 0.2);
      const bande = new THREE.Mesh(r.axe === "z" ? new THREE.BoxGeometry(L, 0.25, 0.5) : new THREE.BoxGeometry(0.5, 0.25, L), matBande);
      bande.position.copy(p);
      groupe.add(sansPioche(bande));
      if (eclairees.has(r)) groupe.add(rectLumiere(c.lumiere, o.intensite * COEF_INTENSITE.plinthe, L, 1, point(r, u, -1.2, PLINTHE - 0.45), r.axe, false));
    }
  }

  // ---------------------------------------------------------------- intérieur des armoires vitrées
  const panneaux = new Map<Boite, THREE.Mesh>();
  if (e.interieur) {
    // intérieur éclairé par le haut : dégradé (clair en haut, plus sombre en bas) et ombre de chaque tablette
    const matInt = new THREE.MeshBasicMaterial({ vertexColors: true });
    const base = new THREE.Color(c.bande);
    for (const b of armoiresVitrees(boites)) {
      const r = repereFace(b);
      const L = r.len - 3, H = r.top - r.bas - 3;
      if (L < 2 || H < 2) continue;
      const tablettes = Math.max(1, Math.round(H / 14) - 1);
      const geo = new THREE.PlaneGeometry(L, H, 1, 48);
      const pos = geo.getAttribute("position"), cols: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        const t = pos.getY(i) / H + 0.5; // 0 en bas, 1 en haut
        const dansEtage = (t * (tablettes + 1)) % 1; // 0 = juste au-dessus d'une tablette, 1 = juste dessous la suivante
        const k = (0.28 + 0.5 * dansEtage ** 1.5) * (0.75 + 0.35 * t);
        cols.push(base.r * k, base.g * k, base.b * k);
      }
      geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
      const pl = new THREE.Mesh(geo, matInt);
      const n = r.pos + r.out * 0.056, u = r.start + r.len / 2, y = (r.bas + r.top) / 2;
      if (r.axe === "z") { pl.position.set(u, y, n); pl.rotation.y = r.out > 0 ? 0 : Math.PI; } else { pl.position.set(n, y, u); pl.rotation.y = r.out > 0 ? Math.PI / 2 : -Math.PI / 2; }
      groupe.add(sansPioche(pl));
      panneaux.set(b, pl);
    }
  }
  return panneaux;
}

/**
 * Bande lumineuse sous le dessus d'un caisson creux (intérieur allumé quand l'armoire ou le tiroir est ouvert le soir),
 * en coordonnées du monde. null si la boîte n'est pas une armoire.
 */
export function bandeInterieure(b: Boite, kelvin: EclairageArmoires["kelvin"]): THREE.Mesh | null {
  if (b.k !== "caisson" && b.k !== "haut" && b.k !== "colonne") return null;
  const r = repereFace(b);
  const L = r.len - 2;
  if (L < 2) return null;
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(COULEURS_DEL[kelvin].bande).multiplyScalar(1.6) });
  mat.userData = { lumineux: true };
  const y = b.z + b.h - 0.75 - 0.2, n = r.pos - r.out * 1.5, u = r.start + r.len / 2;
  const m = new THREE.Mesh(r.axe === "z" ? new THREE.BoxGeometry(L, 0.25, 0.6) : new THREE.BoxGeometry(0.6, 0.25, L), mat);
  m.position.set(r.axe === "z" ? u : n, y, r.axe === "z" ? n : u);
  m.raycast = () => {};
  return m;
}

/**
 * Lueur au fond d'un tiroir ouvert le soir (lumière intérieure, L5) : plan lumineux juste au-dessus du fond de la boîte
 * de tiroir (`fond` = la pièce du fond, coordonnées du plan, position FERMÉE ; l'appelant le met dans le groupe du tiroir).
 */
export function lueurTiroir(fond: { x: number; y: number; z: number; w: number; d: number; h: number }, kelvin: EclairageArmoires["kelvin"]): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
  mat.userData = { lumineux: true };
  // tache de lumière : claire au centre, plus sombre vers les bords de la boîte
  const W = Math.max(0.5, fond.w - 0.2), D = Math.max(0.5, fond.d - 0.2);
  const geo = new THREE.PlaneGeometry(W, D, 12, 12), pos = geo.getAttribute("position"), base = new THREE.Color(COULEURS_DEL[kelvin].bande), cols: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const r = Math.max(Math.abs(pos.getX(i)) / (W / 2), Math.abs(pos.getY(i)) / (D / 2));
    const k = 0.5 * (1 - 0.6 * r * r);
    cols.push(base.r * k, base.g * k, base.b * k);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(fond.x + fond.w / 2, fond.z + fond.h + 0.03, fond.y + fond.d / 2);
  m.raycast = () => {};
  return m;
}
