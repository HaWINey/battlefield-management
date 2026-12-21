import { describe, expect, it } from "vitest";
import { NON_MESUREE, type FicheSaisie } from "../types";
import { aireSignee, dessinDesMurs, enSensHoraire, mursDepuisCoins, remplacerMurs, resoudre, rotationCardinale, versMursSaisie, type Point } from "./commun";

const tourne = (pts: Point[], deg: number): Point[] => {
  const t = (deg * Math.PI) / 180;
  return pts.map(([x, y]) => [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)]);
};

describe("contour → murs", () => {
  it("sens horaire et aire", () => {
    const c: Point[] = [[0, 0], [0, 10], [10, 10], [10, 0]];
    expect(aireSignee(c)).toBeLessThan(0);
    expect(enSensHoraire(c)).toEqual({ coins: [[0, 0], [10, 0], [10, 10], [0, 10]], inverse: true });
  });
  it("rectangle tourné de 30° : redressé, murs d'équerre, premier coin à l'origine", () => {
    const m = mursDepuisCoins(tourne([[1000, 500], [5000, 500], [5000, 3500], [1000, 3500]], 30))!;
    expect(Math.abs(m.rotationDeg - 30)).toBeLessThan(1e-6);
    expect(m.murs.map((x) => [x.longueurMm, x.cap, x.equerre])).toEqual([[4000, 0, true], [3000, 90, true], [4000, 180, true], [3000, 270, true]]);
    expect(m.coins[0]).toEqual([0, 0]);
    expect(rotationCardinale([[0, 0], [10, 0], [10, 10], [0, 10]])).toBeCloseTo(0);
  });
  it("presque d'équerre (0,1°) : longueurs retouchées de quelques mm pour refermer", () => {
    const c: Point[] = [[0, 0], [4000, 0], [4000 + 3000 * Math.sin(0.002), 3000], [0, 3000]];
    const m = mursDepuisCoins(c, { redresser: false })!;
    expect(m.murs.every((x) => x.equerre)).toBe(true);
    expect(m.retoucheMm).toBeLessThan(6);
  });
  it("trop loin de l'équerre pour refermer sans tricher : vrais caps gardés", () => {
    const c: Point[] = [[0, 0], [8000, 0], [8000 + 6000 * Math.sin(0.008), 6000], [0, 6000]];
    const m = mursDepuisCoins(c, { redresser: false, toleranceEquerreDeg: 0.5 })!;
    expect(m.murs.some((x) => !x.equerre)).toBe(true);
    expect(m.retoucheMm).toBe(0);
  });
  it("moins de 3 coins, coins répétés", () => {
    expect(mursDepuisCoins([[0, 0], [1, 1]])).toBeNull();
    expect(mursDepuisCoins([[0, 0], [10, 0], [10, 0], [10, 10], [0, 0]])!.murs).toHaveLength(3);
  });
  it("résolution d'un système et matrice singulière", () => {
    expect(resoudre([[2, 0], [0, 4]], [2, 8])).toEqual([1, 2]);
    expect(resoudre([[1, 2], [2, 4]], [1, 2])).toBeNull();
  });
});

describe("pose dans la fiche", () => {
  const mesure = (mm: number) => ({ mm, etat: "CONFIRMEE" as const });
  const fiche: FicheSaisie = {
    type: "CUISINE", nom: "Cuisine", hauteurPlafond: NON_MESUREE,
    murs: [
      { ref: "m1", direction: "E", longueur: NON_MESUREE, nom: "Évier", genre: "PLEIN" },
      { ref: "m2", direction: "S", longueur: NON_MESUREE },
      { ref: "m3", direction: "O", longueur: NON_MESUREE },
      { ref: "m4", direction: "N", longueur: NON_MESUREE },
    ],
    elements: [
      { ref: "e1", type: "FENETRE", murRef: "m1", position: mesure(10), largeur: mesure(600), profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE },
      { ref: "e2", type: "PORTE", murRef: "m4", position: mesure(10), largeur: mesure(800), profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE },
    ],
    controles: [{ ref: "d1", deMurRef: "m1", aMurRef: "m3", longueur: NON_MESUREE }, { ref: "d2", deMurRef: "m2", aMurRef: "m4", longueur: NON_MESUREE }],
  };
  it("murs gardés au même rang et même direction ; les autres neufs ; caps en biais relevés", () => {
    let n = 0;
    const murs = versMursSaisie(
      [{ longueurMm: 4000, cap: 0, equerre: true }, { longueurMm: 3000, cap: 90, equerre: true }, { longueurMm: 2000, cap: 180, equerre: true }, { longueurMm: 2236, cap: 200.5, equerre: false }, { longueurMm: 1000, cap: 270, equerre: true }],
      fiche.murs, () => `n${++n}`,
    );
    expect(murs.map((m) => m.ref)).toEqual(["m1", "m2", "m3", "n1", "n2"]);
    expect(murs[0]).toMatchObject({ nom: "Évier", genre: "PLEIN", longueur: mesure(4000), cap: null, capFixe: false });
    expect(murs[3]).toMatchObject({ direction: "O", cap: 200.5, capFixe: true });
    const f = remplacerMurs(fiche, murs);
    expect(f.elements.find((e) => e.ref === "e1")!.murRef).toBe("m1");
    expect(f.elements.find((e) => e.ref === "e2")).toMatchObject({ murRef: null, position: NON_MESUREE });
    expect(f.controles!.map((c) => c.ref)).toEqual(["d1"]);
    expect(dessinDesMurs(murs).m1).toBe(400);
  });
});
