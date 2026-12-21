import { describe, it, expect, vi } from "vitest";
import * as THREE from "three";
import { CUISINE } from "@/lib/fiches/exemples";
import { construireScene3d } from "@/lib/fiches/scene-3d";
import { FINIS_DEFAUT } from "@/lib/fiches/finis";

/**
 * Moteur 3D sans WebGL : seul le WebGLRenderer est remplacé par une doublure qui EXAMINE la scène à
 * chaque rendu (la scène three.js, les caméras et les contrôles restent les vrais). Une capture =
 * le rendu qui précède toDataURL : on peut donc dire ce que contient l'image capturée.
 */
const banc = vi.hoisted(() => {
  const element = () =>
    Object.assign(new EventTarget(), {
      style: {} as Record<string, string>,
      setAttribute() {},
      remove() {},
      getRootNode: () => new EventTarget(),
      ownerDocument: new EventTarget(),
      clientWidth: 1600,
      clientHeight: 1000,
      appendChild() {},
      toDataURL: () => "data:image/png;base64,AAAA",
    });
  return { element, rendus: [] as { plafondVisible: boolean }[] };
});

vi.mock("three", async (original) => {
  const T = await original<typeof import("three")>();
  /** Une surface PLATE (horizontale) visible au-dessus de 1 m = un plafond, quel que soit son nom. */
  const plafondVisible = (scene: InstanceType<typeof T.Scene>) => {
    let vu = false;
    scene.updateMatrixWorld(true);
    scene.traverseVisible((o) => {
      const m = o as InstanceType<typeof T.Mesh>;
      if (!m.isMesh) return;
      m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox!;
      const y = new T.Vector3().setFromMatrixPosition(m.matrixWorld).y;
      if (b.max.y - b.min.y < 1e-6 && y > 1) vu = true;
    });
    return vu;
  };
  class FauxRenderer {
    domElement = banc.element();
    setPixelRatio() {}
    setSize() {}
    dispose() {}
    forceContextLoss() {}
    render(scene: InstanceType<typeof T.Scene>) { banc.rendus.push({ plafondVisible: plafondVisible(scene) }); }
  }
  return { ...T, WebGLRenderer: FauxRenderer };
});

// Environnement navigateur minimal (textures dessinées, observation de taille, densité d'écran).
const faux2d = new Proxy({}, { get: () => () => {} });
Object.assign(globalThis, {
  window: { devicePixelRatio: 1 },
  document: { createElement: () => ({ width: 0, height: 0, getContext: () => faux2d }) },
  ResizeObserver: class { observe() {} disconnect() {} },
});

const { Moteur } = await import("./moteur-3d");

function moteur(options?: { captureActivee?: boolean; sansPlafond?: boolean }) {
  const m = new Moteur(banc.element() as unknown as HTMLDivElement, options);
  m.reconstruire(construireScene3d(CUISINE), FINIS_DEFAUT);
  return m;
}
/** Capture comme le dossier, et dit si le plafond était dans l'image. */
function capture(m: InstanceType<typeof Moteur>) {
  banc.rendus.length = 0;
  expect(m.capturerPng()).toMatch(/^data:image\/png;base64,/);
  return banc.rendus.at(-1)!;
}
const pose = (m: InstanceType<typeof Moteur>) => ({ p: m.camera.position.clone(), t: m.controls.target.clone(), fov: m.camera.fov });

describe("moteur 3D — vues capturées pour le dossier de plans", () => {
  it("PLAFOND : jamais dans une image capturée (les trois vues), alors que l'écran garde le sien", () => {
    const pdf = moteur({ captureActivee: true, sansPlafond: true });
    for (const [mode, sens] of [["ensemble", 1], ["interieur", 1], ["interieur", -1]] as const) {
      pdf.cadrer(mode, sens);
      expect(capture(pdf).plafondVisible, `${mode} ${sens}`).toBe(false);
    }
    // Contre-épreuve (le détecteur voit bien un plafond) : l'écran, en vue intérieure, l'affiche toujours.
    const ecran = moteur();
    ecran.cadrer("interieur");
    expect(capture(ecran).plafondVisible).toBe(true);
    ecran.cadrer("ensemble");
    expect(capture(ecran).plafondVisible).toBe(false);
  });

  it("vue intérieure de l'ÉCRAN inchangée : œil 1,6 m à centre + 32 % de la profondeur, champ 70°", () => {
    const sc = construireScene3d(CUISINE);
    const m = moteur();
    m.cadrer("interieur");
    const { p, fov } = pose(m);
    expect(p.y).toBe(1.6);
    const MM = 1 / 1000; // même conversion que le moteur
    // La formule d'avant ; OrbitControls.update() recalcule la position (arrondi ~1e-16, comme avant).
    // L'identité au pixel près de l'écran est vérifiée en navigateur réel contre l'image en production.
    expect(p.z).toBeCloseTo(sc.centre[2] * MM + sc.etendue[1] * MM * 0.32, 9);
    expect(fov).toBe(70);
  });

  it("vue intérieure 2 = MIROIR exact de la vue 1 par rapport au centre (même œil, même champ, même hauteur de regard)", () => {
    const sc = construireScene3d(CUISINE);
    const cz = sc.centre[2] / 1000;
    const m = moteur({ captureActivee: true, sansPlafond: true });
    m.cadrer("interieur", 1);
    const a = pose(m);
    m.cadrer("interieur", -1);
    const b = pose(m);
    expect(b.p.x).toBeCloseTo(a.p.x, 9);
    expect(b.p.y).toBe(1.6);
    expect(b.p.z - cz).toBeCloseTo(-(a.p.z - cz), 9);
    expect(b.t.x).toBeCloseTo(a.t.x, 9);
    expect(b.t.y).toBeCloseTo(a.t.y, 9);
    expect(b.t.z - cz).toBeCloseTo(-(a.t.z - cz), 9);
    expect(b.fov).toBe(70);
    // Regard dans l'autre sens.
    expect(Math.sign(b.t.z - b.p.z)).toBe(-Math.sign(a.t.z - a.p.z));
  });

  it("les TROIS vues d'une page sont prises de trois points de vue différents (donc trois images différentes)", () => {
    const m = moteur({ captureActivee: true, sansPlafond: true });
    const poses = ([["ensemble", 1], ["interieur", 1], ["interieur", -1]] as const).map(([mode, sens]) => {
      m.cadrer(mode, sens);
      const { p, t } = pose(m);
      return `${p.toArray().map((v) => v.toFixed(4))}|${new THREE.Vector3().subVectors(t, p).normalize().toArray().map((v) => v.toFixed(4))}`;
    });
    expect(new Set(poses).size).toBe(3);
  });
});
