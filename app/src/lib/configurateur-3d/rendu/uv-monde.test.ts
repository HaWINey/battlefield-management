import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { uvMonde, veutUvMonde } from "./uv-monde";

/** UV du sommet de `g` le plus proche du point monde (x, z plan, hauteur). */
function uvAu(g: THREE.BufferGeometry, centre: [number, number, number], normale: [number, number, number], monde: [number, number, number]): [number, number] {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  let best = Infinity, r: [number, number] = [NaN, NaN];
  for (let i = 0; i < p.count; i++) {
    if (n.getX(i) !== normale[0] || n.getY(i) !== normale[1] || n.getZ(i) !== normale[2]) continue;
    const d = Math.hypot(p.getX(i) + centre[0] - monde[0], p.getY(i) + centre[1] - monde[1], p.getZ(i) + centre[2] - monde[2]);
    if (d < best) { best = d; r = [uv.getX(i), uv.getY(i)]; }
  }
  return r;
}

describe("UV monde des surfaces à motif", () => {
  it("deux morceaux de dosseret côte à côte : le motif continue (même u au point de contact, v = hauteur réelle)", () => {
    const a = { x: 104, y: -0.6, z: 36, w: 54, d: 0.6, h: 6, m: "dosseret" as const };
    const b = { x: 158, y: -0.6, z: 36, w: 36, d: 0.6, h: 6, m: "dosseret" as const };
    const ga = uvMonde(new THREE.BoxGeometry(a.w, a.h, a.d), a), gb = uvMonde(new THREE.BoxGeometry(b.w, b.h, b.d), b);
    // face +z (three) = face vers la pièce d'un mur à y = 0
    const ua = uvAu(ga, [a.x + a.w / 2, a.z + a.h / 2, a.y + a.d / 2], [0, 0, 1], [158, 36, 0]);
    const ub = uvAu(gb, [b.x + b.w / 2, b.z + b.h / 2, b.y + b.d / 2], [0, 0, 1], [158, 36, 0]);
    expect(ua).toEqual([158, 36]);
    expect(ub).toEqual([158, 36]);
  });

  it("face ±x : u vers la droite de qui regarde (−z pour +x, +z pour −x)", () => {
    const b = { x: 0, y: 0, z: 0, w: 1, d: 10, h: 10, m: "dosseret" as const };
    const g = uvMonde(new THREE.BoxGeometry(1, 10, 10), b);
    expect(uvAu(g, [0.5, 5, 5], [1, 0, 0], [1, 0, 10])[0]).toBe(-10);
    expect(uvAu(g, [0.5, 5, 5], [-1, 0, 0], [0, 0, 10])[0]).toBe(10);
  });

  it("comptoir : v suit la longueur, qu'il soit le long de x ou de y (veinage dans le sens du comptoir)", () => {
    const b = { x: 0, y: 0, z: 34.5, w: 25, d: 100, h: 1.5, m: "comptoir" as const };
    const g = uvMonde(new THREE.BoxGeometry(25, 1.5, 100), b);
    expect(uvAu(g, [12.5, 35.25, 50], [0, 1, 0], [0, 36, 100])).toEqual([0, 100]);
    const c = { x: 0, y: 0, z: 34.5, w: 100, d: 25, h: 1.5, m: "comptoir" as const };
    const gc = uvMonde(new THREE.BoxGeometry(100, 1.5, 25), c);
    expect(uvAu(gc, [50, 35.25, 12.5], [0, 1, 0], [100, 36, 0])).toEqual([0, 100]);
  });

  it("la copie n'est jamais marquée partagée (libérée avec la scène) ; seuls les matériaux à motif", () => {
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.userData.partage = true;
    expect(uvMonde(geo, { x: 0, y: 0, z: 0, w: 1, d: 1, h: 1, m: "dosseret" }).userData.partage).toBe(false);
    expect(veutUvMonde({ m: "dosseret", k: "boite" })).toBe(true);
    expect(veutUvMonde({ m: "armoiresBas", k: "caisson" })).toBe(false);
    expect(veutUvMonde({ m: "comptoir", k: "comptoir", rot: 0.3 })).toBe(false);
  });
});
