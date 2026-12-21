/**
 * UV « monde » des surfaces à motif (céramique, comptoir, plancher) : la texture est ancrée dans la PIÈCE, pas dans
 * chaque boîte. Sans cela, chaque morceau (dosseret découpé autour d'une fenêtre ou sous les armoires, comptoir coupé
 * à chaque module ou autour de l'évier) recommençait son motif à son propre coin : joints décalés d'un morceau à
 * l'autre, veines du quartz cassées à chaque module.
 *
 * Convention (la même que les UV locales de three.js / boiteUv, en pouces) : faces verticales → u vers la DROITE de
 * qui regarde la face, v vers le haut (hauteur réelle depuis le plancher) ; faces horizontales → u, v = x, y du plan,
 * sauf le comptoir, dont v suit la LONGUEUR (le veinage et les lattes courent le long du comptoir, comme une vraie dalle).
 */

import * as THREE from "three";

import type { Boite } from "../build/types";
import type { Materiau } from "../scene/schema";

/** Matériaux dont la texture est ancrée dans la pièce. */
export const MATERIAUX_UV_MONDE: ReadonlySet<Materiau> = new Set<Materiau>(["dosseret", "comptoir", "ceramiqueDouche", "plancherDouche", "plancher", "ceramique"]);

/** Vrai si la boîte doit recevoir des UV monde (boîte droite, matériau à motif). */
export function veutUvMonde(b: Pick<Boite, "m" | "rot" | "forme" | "k">): boolean {
  return MATERIAUX_UV_MONDE.has(b.m) && !b.rot && !b.forme && b.k !== "dalle";
}

/**
 * Copie de `geo` (centrée sur la boîte `b`) avec des UV monde. La copie n'est pas partagée : le moteur la libère
 * avec la scène.
 */
export function uvMonde(geo: THREE.BufferGeometry, b: Pick<Boite, "x" | "y" | "z" | "w" | "d" | "h" | "m">): THREE.BufferGeometry {
  const g = geo.clone();
  g.userData = { ...g.userData, partage: false };
  const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute | undefined;
  if (!n) return g;
  const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  const cx = b.x + b.w / 2, cy = b.z + b.h / 2, cz = b.y + b.d / 2;
  const longX = b.w >= b.d;
  for (let i = 0; i < p.count; i++) {
    const X = p.getX(i) + cx, Y = p.getY(i) + cy, Z = p.getZ(i) + cz;
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    if (ay > ax && ay > az) {
      // comptoir : la LONGUEUR suit v (veines du quartz et lattes du bloc de boucher sont dessinées le long de v)
      if (b.m === "comptoir" && longX) uv.setXY(i, Z, X);
      else uv.setXY(i, X, Z);
    } else if (ax >= az) uv.setXY(i, nx > 0 ? -Z : Z, Y);
    else uv.setXY(i, nz > 0 ? X : -X, Y);
  }
  g.setAttribute("uv", uv);
  return g;
}
