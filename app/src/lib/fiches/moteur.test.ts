import { describe, expect, it } from "vitest";
import { calculerPiece, type MurMoteur } from "./moteur";

const eq = (mm: number | null, cap: number): MurMoteur => ({ mm, cap, capConnu: "equerre" });
const rect = (l: number, p: number) => [eq(l, 0), eq(p, 90), eq(l, 180), eq(p, 270)];
const d = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe("moteur de calcul d'une pièce", () => {
  it("rectangle d'équerre : coins exacts, rien de suspect", () => {
    const r = calculerPiece(rect(4000, 3000))!;
    expect(r.coins.map((c) => c.map(Math.round))).toEqual([[0, 0], [4000, 0], [4000, 3000], [0, 3000]]);
    expect(r.pireEcart).toBeLessThan(0.5);
    expect(r.fermetureBrute).toBeLessThan(0.01);
    expect(r.suspecte).toBeNull();
    expect(r.prochaine).not.toBeNull(); // aucune diagonale : il en conseille une
  });

  it("diagonales d'un rectangle parfait : confirmé, confiance haute, plus rien à conseiller", () => {
    const diag = Math.hypot(4000, 3000);
    const r = calculerPiece(rect(4000, 3000), [{ de: 0, a: 2, mm: diag }, { de: 1, a: 3, mm: diag }])!;
    expect(r.pireEcart).toBeLessThan(0.5);
    expect(r.horsEquerre.every((h) => Math.abs(h) < 0.02)).toBe(true);
    expect(r.prochaine).toBeNull();
    expect(r.confiance).toBe(100);
  });

  it("pièce hors d'équerre : les diagonales donnent les vrais angles", () => {
    // Parallélogramme : les murs nord-sud penchent de 2°.
    const a = 2 * Math.PI / 180;
    const P: [number, number][] = [[0, 0], [4000, 0], [4000 + 3000 * Math.sin(a), 3000 * Math.cos(a)], [3000 * Math.sin(a), 3000 * Math.cos(a)]];
    const r = calculerPiece(rect(4000, 3000), [{ de: 0, a: 2, mm: d(P[0], P[2]) }, { de: 1, a: 3, mm: d(P[1], P[3]) }])!;
    expect(r.pireEcart).toBeLessThan(2);
    expect(Math.abs(r.horsEquerre[1])).toBeGreaterThan(1.7);
    expect(Math.abs(r.horsEquerre[1])).toBeLessThan(2.3);
    expect(d(r.coins[2], P[2])).toBeLessThan(5);
    expect(r.suspecte).toBeNull();
  });

  it("mur en biais (cap libre) : placé par une diagonale", () => {
    // Pan coupé : rectangle 4000 × 3000 dont le coin sud-est est coupé à 45° sur 1000.
    const P: [number, number][] = [[0, 0], [4000, 0], [4000, 2000], [3000, 3000], [0, 3000]];
    const murs: MurMoteur[] = [eq(4000, 0), eq(2000, 90), { mm: d(P[2], P[3]), cap: 150, capConnu: "libre" }, eq(3000, 180), eq(3000, 270)];
    const r = calculerPiece(murs, [{ de: 0, a: 2, mm: d(P[0], P[2]) }, { de: 0, a: 3, mm: d(P[0], P[3]) }])!;
    expect(Math.round(r.caps[2])).toBe(135);
    expect(d(r.coins[3], P[3])).toBeLessThan(3);
    expect(r.pireEcart).toBeLessThan(2);
  });

  it("une longueur fausse : le moteur la désigne", () => {
    const diag = Math.hypot(4000, 3000);
    const murs = rect(4000, 3000);
    murs[2] = eq(4100, 180); // 100 mm de trop
    const r = calculerPiece(murs, [{ de: 0, a: 2, mm: diag }, { de: 1, a: 3, mm: diag }])!;
    expect(r.suspecte?.ref).toEqual({ genre: "mur", index: 2 });
    expect(Math.abs(r.suspecte!.ecartMm - 100)).toBeLessThan(15);
    expect(r.confiance).toBeLessThan(60);
  });

  it("une diagonale fausse : c'est elle qui ressort, pas les murs", () => {
    const diag = Math.hypot(4000, 3000);
    const r = calculerPiece(rect(4000, 3000), [{ de: 0, a: 2, mm: diag + 80 }, { de: 1, a: 3, mm: diag }])!;
    expect(r.suspecte?.ref).toEqual({ genre: "controle", index: 0 });
  });

  it("mur non mesuré : déduit de la fermeture", () => {
    const murs = rect(4000, 3000);
    murs[3] = { mm: null, cap: 270, capConnu: "equerre", dessinMm: 2500 };
    const r = calculerPiece(murs)!;
    expect(Math.round(r.longueurs[3])).toBe(3000);
    expect(r.fermetureBrute).toBeNull();
  });

  it("pièce en L : fermée, surface cohérente", () => {
    const murs = [eq(5000, 0), eq(2000, 90), eq(2000, 180), eq(2000, 90), eq(3000, 180), eq(4000, 270)];
    const r = calculerPiece(murs)!;
    expect(r.coins.map((c) => c.map(Math.round))).toEqual([[0, 0], [5000, 0], [5000, 2000], [3000, 2000], [3000, 4000], [0, 4000]]);
  });

  it("moins de 3 murs : rien", () => expect(calculerPiece([eq(1000, 0), eq(1000, 180)])).toBeNull());
});
