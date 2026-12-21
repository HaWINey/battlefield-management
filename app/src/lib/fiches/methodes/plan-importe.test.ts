import { describe, expect, it } from "vitest";
import type { Point } from "./commun";
import {
  accrocher, bornesTraits, comparerPlanReel, contourEnMurs, echelleDepuisCote, longueurMm, lireDxf, pointsAccroche, pointsBombe, traitsDxf, versMm,
} from "./plan-importe";

/** DXF ASCII minimal : en-tête (pouces), une pièce 120 × 96 po en LWPOLYLINE fermée, une ligne, un arc, un cercle, un texte. */
const DXF = [
  "0", "SECTION", "2", "HEADER",
  "9", "$ACADVER", "1", "AC1015",
  "9", "$INSUNITS", "70", "1",
  "0", "ENDSEC",
  "0", "SECTION", "2", "ENTITIES",
  "0", "LWPOLYLINE", "8", "MURS", "90", "4", "70", "1",
  "10", "0", "20", "96",
  "10", "120", "20", "96",
  "10", "120", "20", "0",
  "10", "0", "20", "0",
  "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "10", "21", "0",
  "0", "ARC", "8", "0", "10", "60", "20", "48", "40", "12", "50", "0", "51", "90",
  "0", "CIRCLE", "8", "0", "10", "30", "20", "30", "40", "6",
  "0", "TEXT", "8", "0", "10", "1", "20", "1", "1", "Cuisine",
  "0", "ENDSEC",
  "0", "EOF",
].join("\r\n");

describe("échelle et contour", () => {
  it("échelle depuis une cote connue", () => {
    const e = echelleDepuisCote([100, 100], [500, 100], 3048)!;
    expect(e.mmParUnite).toBeCloseTo(7.62);
    expect(versMm([10, 20], e)).toEqual([76.2, 152.4]);
    expect(longueurMm([0, 0], [0, 100], e)).toBeCloseTo(762);
    expect(echelleDepuisCote([1, 1], [1, 1], 1000)).toBeNull();
    expect(echelleDepuisCote([1, 1], [9, 1], 0)).toBeNull();
  });
  it("contour tracé → murs (sens horaire, sans rotation)", () => {
    const e = { mmParUnite: 10 };
    // Tracé dans le sens antihoraire à l'écran : remis en sens horaire.
    const m = contourEnMurs([[0, 0], [0, 300], [400, 300], [400, 0]], e)!;
    expect(m.inverse).toBe(true);
    expect(m.murs.map((x) => [x.longueurMm, x.cap, x.equerre])).toEqual([[4000, 0, true], [3000, 90, true], [4000, 180, true], [3000, 270, true]]);
    expect(m.aireMm2).toBe(12e6);
  });
  it("plan numérisé de travers : redressé sur demande", () => {
    const t = (2 * Math.PI) / 180, r = (p: Point): Point => [p[0] * Math.cos(t) - p[1] * Math.sin(t), p[0] * Math.sin(t) + p[1] * Math.cos(t)];
    const pts = ([[0, 0], [400, 0], [400, 300], [0, 300]] as Point[]).map(r);
    expect(contourEnMurs(pts, { mmParUnite: 10 })!.murs.every((x) => !x.equerre)).toBe(true);
    expect(contourEnMurs(pts, { mmParUnite: 10 }, { redresser: true })!.murs.every((x) => x.equerre)).toBe(true);
  });
});

describe("plan contre réel", () => {
  it("verdict mur par mur", () => {
    const c = comparerPlanReel([3048, 2438, 3048, 2438], [3050, 2460, 3150, null]);
    expect(c.lignes.map((l) => [l.ecartMm, l.verdict])).toEqual([[2, "concorde"], [22, "petit-ecart"], [102, "ecart"], [null, "a-mesurer"]]);
    expect(c.resume).toEqual({ concorde: 1, "petit-ecart": 1, ecart: 1, "a-mesurer": 1 });
    expect(c.echelleDouteuse).toBeNull();
  });
  it("toutes les cotes décalées du même pourcentage : échelle du plan douteuse", () => {
    const plan = [3000, 2000, 3000, 2000];
    const c = comparerPlanReel(plan, plan.map((p) => Math.round(p * 1.03)));
    expect(c.echelleDouteuse?.pourcent).toBeCloseTo(3, 1);
  });
});

describe("lecteur DXF", () => {
  it("lit les unités et les quatre sortes d'entités", () => {
    const d = lireDxf(DXF)!;
    expect(d.unitesCode).toBe(1);
    expect(d.mmParUnite).toBe(25.4);
    expect(d.entites.map((e) => e.genre)).toEqual(["polyligne", "ligne", "arc", "cercle"]);
    expect(d.ignorees).toBe(1);
    const p = d.entites[0];
    expect(p.genre === "polyligne" && p.fermee).toBe(true);
    expect(p.genre === "polyligne" && p.points).toEqual([[0, 96], [120, 96], [120, 0], [0, 0]]);
    expect(d.entites[1]).toEqual({ genre: "ligne", a: [0, 0], b: [10, 0], calque: "0" });
    expect(d.entites[2]).toMatchObject({ genre: "arc", centre: [60, 48], rayon: 12, debutDeg: 0, finDeg: 90 });
  });
  it("refuse ce qui n'est pas un DXF ASCII", () => {
    expect(lireDxf("")).toBeNull();
    expect(lireDxf("bonjour\nle monde")).toBeNull();
    expect(lireDxf("AutoCAD Binary DXF\r\n...")).toBeNull();
    expect(lireDxf("0\nEOF\n")).toBeNull();
  });
  it("traits à l'écran (y retourné), accroche, bornes", () => {
    const d = lireDxf(DXF)!;
    const t = traitsDxf(d);
    expect(t[0]).toEqual([[0, -96], [120, -96], [120, -0], [0, -0], [0, -96]]);
    // L'arc de 0° à 90° monte (y DXF) : à l'écran il va vers le haut (y négatif).
    expect(t[2][0][0]).toBeCloseTo(72); expect(t[2][t[2].length - 1][1]).toBeCloseTo(-60);
    const b = bornesTraits(t)!;
    expect(b.minX).toBe(0); expect(b.maxX).toBe(120); expect(b.minY).toBe(-96);
    const pts = pointsAccroche(d);
    expect(accrocher([119, -95], pts, 3)).toEqual([120, -96]);
    expect(accrocher([50, -50], pts, 3)).toEqual([50, -50]);
    expect(bornesTraits([])).toBeNull();
  });
  it("pièce du DXF → murs en mm grâce à $INSUNITS", () => {
    const d = lireDxf(DXF)!;
    const p = d.entites[0];
    if (p.genre !== "polyligne") throw new Error("polyligne attendue");
    const m = contourEnMurs(p.points.map((q): Point => [q[0], -q[1]]), { mmParUnite: d.mmParUnite! })!;
    expect(m.murs.map((x) => x.longueurMm).sort()).toEqual([2438, 2438, 3048, 3048]);
  });
  it("bombé : demi-cercle et quart de cercle", () => {
    const demi = pointsBombe([0, 0], [2, 0], 1, 10);
    // Bombé positif = sens antihoraire (y vers le haut) de p vers q : l'arc passe SOUS la corde.
    expect(Math.min(...demi.map((p) => p[1]))).toBeCloseTo(-1, 2);
    expect(demi[demi.length - 1]).toEqual([2, 0]);
    const quart = pointsBombe([0, 0], [1, 1], Math.tan(Math.PI / 8));
    quart.forEach((p) => expect(Math.hypot(p[0], p[1] - 1)).toBeCloseTo(1, 6));
    expect(pointsBombe([0, 0], [5, 0], 0)).toEqual([[0, 0], [5, 0]]);
  });
});
