import { describe, expect, it } from "vitest";
import { boitesSeTouchent, murEntre, murTraverseBoite, placerEtiquettes, placerPlus, type Pt } from "./croquis";

// Échelle d'un téléphone : dessin de 1000 unités affiché sur ~360 px → 2,8 unités par pixel.
const PX = 1000 / 360;
const OPTS = { rPlus: 20 * PX, base: 24 * PX, pas: 14 * PX, marge: 3 * PX };
// « 3  à mesurer » : mêmes tailles que l'écran (13 px gras, chiffre du mur, marges).
const A_MESURER = { long: (9 * 8 + 18) * PX, ep: 18 * PX };

const murs = (c: Pt[]) => c.map((a, i) => ({ a, b: c[(i + 1) % c.length] }));

function verifier(coins: Pt[], tailles = coins.map(() => A_MESURER)) {
  const m = murs(coins);
  const plus = placerPlus(m, 20 * PX);
  const et = placerEtiquettes(m, tailles, plus, OPTS);
  et.forEach((e, i) => {
    // aucune autre étiquette touchée
    et.forEach((f, j) => { if (j > i) expect(boitesSeTouchent(e.boite, f.boite), `étiquettes ${i + 1} et ${j + 1}`).toBe(false); });
    // aucun « + » touché
    plus.forEach((p, j) => expect(boitesSeTouchent(e.boite, { x: p.x, y: p.y, w: 2 * OPTS.rPlus, h: 2 * OPTS.rPlus }), `étiquette ${i + 1} et « + » ${j + 1}`).toBe(false));
    // jamais coupée par le bord du dessin (1000 × 1000)
    expect(e.boite.x - e.boite.w / 2 >= 0 && e.boite.x + e.boite.w / 2 <= 1000 && e.boite.y - e.boite.h / 2 >= 0 && e.boite.y + e.boite.h / 2 <= 1000, `étiquette ${i + 1} dans le dessin`).toBe(true);
    // jamais un mur parallèle entre la longueur et son mur (on la lirait comme la longueur du voisin)
    expect(murEntre(m, i, e.boite), `étiquette ${i + 1} : à côté d'un mur parallèle, de l'autre côté du sien`).toBe(false);
    // aucun mur traversé
    m.forEach((s, j) => expect(murTraverseBoite(s.a, s.b, e.boite), `étiquette ${i + 1} sur le mur ${j + 1}`).toBe(false));
    // reste près de SON mur : écart entre l'étiquette et le mur (segment) borné ; en face du mur, ou juste
    // après son bout pour un mur plus court que son étiquette
    const { a, b } = m[i];
    const q = e.boite;
    const dx = Math.max(0, Math.min(a.x, b.x) - (q.x + q.w / 2), (q.x - q.w / 2) - Math.max(a.x, b.x));
    const dy = Math.max(0, Math.min(a.y, b.y) - (q.y + q.h / 2), (q.y - q.h / 2) - Math.max(a.y, b.y));
    expect(Math.hypot(dx, dy), `étiquette ${i + 1} près de son mur`).toBeLessThanOrEqual(OPTS.base + 4 * OPTS.pas + 0.01);
  });
  return et;
}

describe("placerEtiquettes — longueurs écrites le long des murs", () => {
  it("pièce en L de la capture v2-02 (avant la mesure : « à mesurer » partout) : rien ne se touche", () => {
    verifier([{ x: 150, y: 160 }, { x: 840, y: 160 }, { x: 840, y: 460 }, { x: 455, y: 460 }, { x: 455, y: 850 }, { x: 150, y: 850 }]);
  });

  it("angle rentrant très serré (décroché de 120 unités ≈ la taille d'un « + ») : rien ne se touche, chaque longueur reste près de son mur", () => {
    verifier([{ x: 120, y: 140 }, { x: 880, y: 140 }, { x: 880, y: 820 }, { x: 620, y: 820 }, { x: 620, y: 700 }, { x: 500, y: 700 }, { x: 500, y: 820 }, { x: 120, y: 820 }]);
  });

  it("décroché serré dessiné sur le banc v3 (≈ 40 px à l'écran, aussi petit qu'un « + ») : aucune longueur ne touche rien", () => {
    const et = verifier([{ x: 174, y: 192 }, { x: 826, y: 192 }, { x: 826, y: 806 }, { x: 560, y: 806 }, { x: 560, y: 696 }, { x: 446, y: 696 }, { x: 446, y: 806 }, { x: 174, y: 806 }]);
    // les longueurs du décroché ne se croisent pas : 4 à droite de son mur (x = 560), 6 à gauche du sien (x = 446),
    // 5 au-dessus du sien (y = 696) — jamais sous les murs du bas
    expect(et[3].c.x).toBeGreaterThan(560);
    expect(et[5].c.x).toBeLessThan(446);
    expect(et[4].c.y).toBeLessThan(696);
  });

  it("coin rentrant serré en haut à droite (murs de 120 et 150 unités)", () => {
    verifier([{ x: 120, y: 140 }, { x: 730, y: 140 }, { x: 730, y: 290 }, { x: 850, y: 290 }, { x: 850, y: 830 }, { x: 120, y: 830 }]);
  });

  it("L étroit dont les murs 3 et 4 forment un coin rentrant profond", () => {
    verifier([{ x: 100, y: 120 }, { x: 900, y: 120 }, { x: 900, y: 380 }, { x: 330, y: 380 }, { x: 330, y: 880 }, { x: 100, y: 880 }]);
  });

  it("rectangle simple : chaque longueur au milieu de son mur, collée au mur (aucun déplacement inutile)", () => {
    const c = [{ x: 200, y: 220 }, { x: 800, y: 220 }, { x: 800, y: 700 }, { x: 200, y: 700 }];
    const et = verifier(c);
    expect(et[0].c.x).toBeCloseTo(500);
    expect(et[0].c.y).toBeCloseTo(220 - OPTS.base - A_MESURER.ep / 2);
    expect(et[1].vertical).toBe(true);
  });

  it("mesures entrées (« 12 pi 6 po ») : même garantie", () => {
    const court = { long: (9 * 8 + 18) * PX, ep: 18 * PX };
    verifier([{ x: 150, y: 160 }, { x: 840, y: 160 }, { x: 840, y: 460 }, { x: 455, y: 460 }, { x: 455, y: 850 }, { x: 150, y: 850 }], Array(6).fill(court));
  });
});
