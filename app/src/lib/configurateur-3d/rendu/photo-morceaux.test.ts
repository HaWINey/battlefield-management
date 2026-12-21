import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { morceauxParGroupe } from "./photo";

describe("image réaliste : un maillage par matériau", () => {
  it("géométrie indexée : index découpé par groupe, attributs partagés", () => {
    const g = new THREE.BoxGeometry(1, 1, 1); // 6 groupes (une face = un matériau)
    const m = morceauxParGroupe(g, []);
    expect(m).toHaveLength(6);
    expect(m.map((x) => x.materialIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(m.every((x) => x.geo.index!.count === 6 && x.geo.groups.length === 0)).toBe(true);
    expect(m[0].geo.getAttribute("position")).toBe(g.getAttribute("position"));
    expect(Array.from(m[1].geo.index!.array)).toEqual(Array.from(g.index!.array.slice(6, 12)));
  });

  it("géométrie non indexée : attributs découpés", () => {
    const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const m = morceauxParGroupe(g, []);
    expect(m).toHaveLength(6);
    expect(m[2].geo.getAttribute("position").count).toBe(6);
    expect(Array.from(m[2].geo.getAttribute("position").array)).toEqual(Array.from((g.getAttribute("position").array as Float32Array).slice(36, 54)));
  });
});
