import { describe, expect, it } from "vitest";
import { arcDeMur } from "../forme";
import { NON_MESUREE, type FicheSaisie } from "../types";
import {
  ajusterArc, aireSousProfil, analyserDecalages, appliquerArc, ecartSimplification, positionsRegulieres, problemeDecalages, remplacerMurParSegments, segmentsEnMurs, simplifier, type Decalage,
} from "./decalages";

/** Décalages d'un arc de corde `c` et de flèche `s` (signée), tous les `pas` mm. */
function surArc(c: number, s: number, pas: number, bruit = false): Decalage[] {
  const R = (c * c) / (8 * Math.abs(s)) + Math.abs(s) / 2;
  return positionsRegulieres(c, pas).map((x, k) => {
    const y = Math.sign(s) * (Math.sqrt(R * R - (x - c / 2) ** 2) - (R - Math.abs(s)));
    return { positionMm: x, decalageMm: Math.round(y + (bruit && x > 0 && x < c ? ((k * 7919 + 3) % 5) - 2 : 0)) };
  });
}

describe("positions et contrôles", () => {
  it("positions régulières, bout compris", () => {
    expect(positionsRegulieres(1000, 300)).toEqual([0, 300, 600, 900, 1000]);
    expect(positionsRegulieres(900, 300)).toEqual([0, 300, 600, 900]);
    expect(positionsRegulieres(0, 300)).toEqual([]);
  });
  it("problèmes dits en clair", () => {
    expect(problemeDecalages([{ positionMm: 0, decalageMm: 0 }])).toMatch(/trois/);
    expect(problemeDecalages([{ positionMm: 0, decalageMm: 0 }, { positionMm: 500, decalageMm: 0 }, { positionMm: 400, decalageMm: 0 }])).toMatch(/suivre la ligne/);
    expect(problemeDecalages(surArc(3000, 300, 300))).toBeNull();
    expect(analyserDecalages([{ positionMm: 0, decalageMm: 0 }])).toBeNull();
  });
});

describe("arc (corde + flèche)", () => {
  it("arc exact bombé vers l'extérieur", () => {
    const r = analyserDecalages(surArc(3000, 300, 300))!;
    expect(r.arc!.cordeMm).toBeCloseTo(3000, 0);
    expect(Math.abs(r.arc!.flecheMm - 300)).toBeLessThan(1);
    expect(r.arc!.ecartMaxMm).toBeLessThan(1);
    expect(r.arc!.rayonMm).toBeCloseTo(3900, -1);
    expect(r.aireArcMm2).toBeCloseTo(arcDeMur(3000, 300).aireMm2, -4);
    expect(r.aireMm2).toBeGreaterThan(0);
    // Le profil (polyligne) sous-estime un peu l'arc.
    expect(r.aireMm2).toBeLessThan(r.aireArcMm2);
    expect(r.aireMm2 / r.aireArcMm2).toBeGreaterThan(0.97);
    expect(r.longueurProfilMm).toBeGreaterThan(3000);
  });
  it("arc rentrant (vers la pièce) : flèche et aire négatives", () => {
    const r = analyserDecalages(surArc(2400, -150, 200))!;
    expect(Math.abs(r.arc!.flecheMm + 150)).toBeLessThan(1);
    expect(r.aireMm2).toBeLessThan(0);
    expect(r.aireArcMm2).toBeLessThan(0);
  });
  it("bruit de ±2 mm : flèche à quelques mm, écart maximal petit", () => {
    const r = analyserDecalages(surArc(3000, 300, 150, true))!;
    expect(Math.abs(r.arc!.flecheMm - 300)).toBeLessThan(3);
    expect(r.arc!.ecartMaxMm).toBeLessThan(4);
  });
  it("mur droit : flèche nulle, aire nulle", () => {
    const r = analyserDecalages(positionsRegulieres(2000, 400).map((x) => ({ positionMm: x, decalageMm: 0 })))!;
    expect(r.arc!.flecheMm).toBe(0);
    expect(r.arc!.ecartMaxMm).toBe(0);
    expect(r.aireMm2).toBe(0);
  });
  it("ligne qui ne touche pas les coins (décalages aux bouts) : la corde suit les bouts", () => {
    const pts = surArc(3000, 300, 300).map((d) => ({ ...d, decalageMm: d.decalageMm + 50 }));
    const a = ajusterArc(pts.map((d) => [d.positionMm, d.decalageMm]))!;
    expect(Math.abs(a.flecheMm - 300)).toBeLessThan(1);
  });
});

describe("segments (mur irrégulier)", () => {
  const V: Decalage[] = [0, 50, 100, 150, 100, 50, 0].map((d, i) => ({ positionMm: i * 500, decalageMm: d }));
  it("simplification de Douglas-Peucker", () => {
    const r = analyserDecalages(V)!;
    const s = simplifier(r.profil, 5);
    expect(s).toEqual([[0, 0], [1500, 150], [3000, 0]]);
    expect(ecartSimplification(r.profil, s)).toBeLessThan(1e-9);
    expect(simplifier(r.profil, 200)).toEqual([[0, 0], [3000, 0]]);
    expect(r.aireMm2).toBeCloseTo((3000 * 150) / 2, 0);
    expect(aireSousProfil([[0, 0], [5, 2], [10, 0]])).toBe(10);
  });
  it("segments → murs : caps par rapport au mur remplacé", () => {
    const m = segmentsEnMurs([[0, 0], [1500, 150], [3000, 0]], 0);
    expect(m).toHaveLength(2);
    expect(m[0].longueurMm).toBe(Math.round(Math.hypot(1500, 150)));
    // Vers l'extérieur d'un mur parcouru vers l'est = vers le nord (cap < 360).
    expect(m[0].cap).toBeCloseTo(360 - 5.71, 1);
    expect(m[1].cap).toBeCloseTo(5.71, 1);
    expect(m.every((x) => !x.equerre)).toBe(true);
    // Mur parcouru vers le sud : tout tourne de 90°.
    expect(segmentsEnMurs([[0, 0], [1500, 150], [3000, 0]], 90)[1].cap).toBeCloseTo(95.71, 1);
    // Redan à angle droit : murs d'équerre.
    const redan = segmentsEnMurs([[0, 0], [1000, 0], [1000, 300], [2000, 300], [2000, 0], [3000, 0]], 0);
    expect(redan.map((x) => [x.longueurMm, x.cap, x.equerre])).toEqual([[1000, 0, true], [300, 270, true], [1000, 0, true], [300, 90, true], [1000, 0, true]]);
  });
});

describe("pose dans la fiche", () => {
  const mesure = (mm: number) => ({ mm, etat: "CONFIRMEE" as const });
  const fiche: FicheSaisie = {
    type: "SALON", nom: "Salon", hauteurPlafond: NON_MESUREE,
    murs: [
      { ref: "m1", direction: "E", longueur: mesure(3000), nom: "Façade" },
      { ref: "m2", direction: "S", longueur: mesure(2000) },
      { ref: "m3", direction: "O", longueur: mesure(3000) },
      { ref: "m4", direction: "N", longueur: mesure(2000) },
    ],
    elements: [
      { ref: "e1", type: "FENETRE", murRef: "m1", position: mesure(200), largeur: mesure(600), profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE },
      { ref: "e2", type: "FENETRE", murRef: "m1", position: mesure(2000), largeur: mesure(600), profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE },
    ],
    controles: [{ ref: "d1", deMurRef: "m1", aMurRef: "m3", longueur: mesure(3606) }],
  };
  it("arc : la corde et la flèche", () => {
    const f = appliquerArc(fiche, "m1", { cordeMm: 3000.4, flecheMm: 299.6 });
    expect(f.murs[0].longueur).toEqual(mesure(3000));
    expect(f.murs[0].flecheMm).toBe(300);
    expect(appliquerArc(fiche, "m1", { cordeMm: 3000, flecheMm: 0.2 }).murs[0].flecheMm).toBeNull();
  });
  it("segments : le premier garde la référence, les ouvertures trop loin sont détachées", () => {
    let n = 0;
    const f = remplacerMurParSegments(fiche, "m1", segmentsEnMurs([[0, 0], [1500, 150], [3000, 0]], 0), () => `n${++n}`)!;
    expect(f.murs.map((m) => m.ref)).toEqual(["m1", "n1", "m2", "m3", "m4"]);
    expect(f.murs[0].nom).toBe("Façade");
    expect(f.murs[1].nom).toBe("Façade (2)");
    expect(f.murs[0].capFixe).toBe(true);
    expect(f.murs[0].direction).toBe("E");
    expect(f.elements.find((e) => e.ref === "e1")!.murRef).toBe("m1");
    expect(f.elements.find((e) => e.ref === "e2")!.murRef).toBeNull();
    expect(f.controles).toEqual(fiche.controles);
    expect(remplacerMurParSegments(fiche, "inconnu", [], () => "x")).toBeNull();
  });
});
