import { describe, expect, it } from "vitest";
import { distance, ecartAngle, type Point } from "./commun";
import { angleCroisement, calculerDeuxStations, coteDe, intersectionCercles, mursDeuxStations, nomObservation, type ControleStations, type ReleveDeuxStations } from "./deux-stations";

/** Bruit déterministe de −2 à +2 mm. */
const bruit = (k: number) => ((k * 7919 + 13) % 5) - 2;

function releve(piece: Point[], A: Point, B: Point, o: { bruit?: boolean; C?: Point; controles?: boolean; fausse?: { coin: number; station: "A" | "B" | "C"; mm: number } } = {}): ReleveDeuxStations {
  let k = 0;
  const d = (p: Point, q: Point) => Math.round(distance(p, q) + (o.bruit ? bruit(k++) : 0));
  const controles: ControleStations[] = o.controles ? piece.map((_, i) => ({ de: i, a: (i + 1) % piece.length, mm: d(piece[i], piece[(i + 1) % piece.length]) })) : [];
  return {
    baseMm: d(A, B),
    stationC: o.C ? { depuisA: d(o.C, A), depuisB: d(o.C, B), cote: coteDe(A, B, o.C)! } : null,
    coins: piece.map((p, i) => ({
      distances: {
        A: d(p, A) + (o.fausse?.coin === i && o.fausse.station === "A" ? o.fausse.mm : 0),
        B: d(p, B) + (o.fausse?.coin === i && o.fausse.station === "B" ? o.fausse.mm : 0),
        ...(o.C ? { C: d(p, o.C) } : {}),
      },
      // Le côté du premier coin seulement : les autres sont déduits.
      cote: i === 0 ? coteDe(A, B, p) : null,
    })),
    controles,
  };
}

/** Longueurs et angles intérieurs (virages) attendus d'un contour en sens horaire. */
const longueurs = (c: Point[]) => c.map((p, i) => distance(p, c[(i + 1) % c.length]));
const virages = (caps: number[]) => caps.map((c, i) => ecartAngle(caps[(i + 1) % caps.length], c));
const capsDe = (c: Point[]) => c.map((p, i) => { const q = c[(i + 1) % c.length]; return (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI; });

function verifier(piece: Point[], A: Point, B: Point, toleranceMm: number, o: Parameters<typeof releve>[3] = {}) {
  const res = calculerDeuxStations(releve(piece, A, B, o))!;
  expect(res).not.toBeNull();
  expect(res.complet).toBe(true);
  expect(res.avertissements.filter((a) => a.genre !== "incomplet")).toEqual([]);
  const m = mursDeuxStations(res)!;
  expect(m.murs).toHaveLength(piece.length);
  m.murs.forEach((mur, i) => expect(Math.abs(mur.longueurMm - longueurs(piece)[i])).toBeLessThanOrEqual(toleranceMm));
  const vAttendus = virages(capsDe(piece)), vObtenus = virages(m.murs.map((x) => x.cap));
  vObtenus.forEach((v, i) => expect(Math.abs(ecartAngle(v, vAttendus[i]))).toBeLessThan(0.3));
  return { res, m };
}

const RECTANGLE: Point[] = [[0, 0], [4000, 0], [4000, 3000], [0, 3000]];
const EN_L: Point[] = [[0, 0], [5000, 0], [5000, 2000], [2500, 2000], [2500, 4000], [0, 4000]];
const TRAPEZE: Point[] = [[0, 0], [5000, 0], [4000, 3000], [1000, 3000]];
const PAN_COUPE: Point[] = [[0, 0], [4000, 0], [4000, 2000], [3000, 3000], [0, 3000]];

describe("intersection de deux cercles", () => {
  it("donne les deux points, droite d'abord (côté sud d'une ligne vers l'est)", () => {
    const x = intersectionCercles([0, 0], 5, [8, 0], 5)!;
    expect(x.p[0][0]).toBeCloseTo(4); expect(x.p[0][1]).toBeCloseTo(3);
    expect(x.p[1][1]).toBeCloseTo(-3);
    expect(coteDe([0, 0], [8, 0], x.p[0])).toBe("droite");
    expect(coteDe([0, 0], [8, 0], x.p[1])).toBe("gauche");
  });
  it("cercles qui se manquent de peu = tangents ; de beaucoup = null", () => {
    const t = intersectionCercles([0, 0], 3995, [8000, 0], 3995)!;
    expect(t.tangent).toBe(true);
    expect(t.p[0][0]).toBeCloseTo(4000);
    expect(intersectionCercles([0, 0], 1000, [8000, 0], 1000)).toBeNull();
  });
  it("angle de croisement", () => {
    expect(angleCroisement([0, 0], [1, 0], [0, 1])).toBeCloseTo(90);
    expect(angleCroisement([0, 0], [1, 0], [2, 0.001])).toBeLessThan(1);
  });
});

describe("deux stations : pièces connues, mesures exactes", () => {
  it("rectangle", () => {
    const { m, res } = verifier(RECTANGLE, [1200, 1500], [2800, 1400], 3);
    expect(m.murs.every((x) => x.equerre)).toBe(true);
    expect(m.aireMm2).toBeCloseTo(12e6, -4);
    expect(res.surplus).toBe(0);
    expect(res.coteDeduite.slice(1).every(Boolean)).toBe(true);
  });
  it("pièce en L (coin rentrant)", () => {
    const { m } = verifier(EN_L, [1000, 1000], [3500, 900], 3);
    expect(m.murs.every((x) => x.equerre)).toBe(true);
  });
  it("trapèze (deux murs en biais)", () => {
    const { m } = verifier(TRAPEZE, [2500, 600], [2500, 2400], 3);
    expect(m.murs.filter((x) => !x.equerre)).toHaveLength(2);
  });
  it("pan coupé", () => {
    const { m } = verifier(PAN_COUPE, [1000, 1500], [3000, 1300], 3);
    const biais = m.murs.filter((x) => !x.equerre);
    expect(biais).toHaveLength(1);
    expect(Math.abs(biais[0].longueurMm - Math.hypot(1000, 1000))).toBeLessThanOrEqual(2);
  });
  it("pièce relevée à l'envers (sens antihoraire) : remise en sens horaire", () => {
    const envers = [RECTANGLE[0], ...RECTANGLE.slice(1).reverse()];
    const res = calculerDeuxStations(releve(envers, [1200, 1500], [2800, 1400]))!;
    const m = mursDeuxStations(res)!;
    expect(m.inverse).toBe(true);
    m.murs.map((x) => x.longueurMm).sort().forEach((l, i) => expect(Math.abs(l - [3000, 3000, 4000, 4000][i])).toBeLessThanOrEqual(2));
  });
});

describe("deux stations : bruit de ±2 mm", () => {
  it.each([
    ["rectangle", RECTANGLE, [1200, 1500], [2800, 1400]],
    ["L", EN_L, [1000, 1000], [3500, 900]],
    ["trapèze", TRAPEZE, [2500, 600], [2500, 2400]],
    ["pan coupé", PAN_COUPE, [1000, 1500], [3000, 1300]],
  ] as [string, Point[], Point, Point][])("%s : murs à quelques mm près", (_, piece, A, B) => {
    const { res } = verifier(piece, A, B, 12, { bruit: true });
    expect(res.suspecte).toBeNull();
  });
  it("avec la station C et les murs au ruban : tout concorde, du surplus", () => {
    const { res, m } = verifier(RECTANGLE, [1200, 1500], [2800, 1400], 6, { bruit: true, C: [2000, 2400], controles: true });
    expect(res.surplus).toBeGreaterThan(4);
    expect(res.pireEcart).toBeLessThanOrEqual(6);
    expect(res.suspecte).toBeNull();
    expect(m.murs.every((x) => x.equerre)).toBe(true);
  });
});

describe("deux stations : mesure suspecte", () => {
  it("une distance fausse de 40 mm est nommée", () => {
    const res = calculerDeuxStations(releve(RECTANGLE, [1200, 1500], [2800, 1400], { C: [2000, 2400], controles: true, fausse: { coin: 2, station: "A", mm: 40 } }))!;
    expect(res.pireEcart).toBeGreaterThan(6);
    expect(res.suspecte?.ref).toEqual({ genre: "coin", coin: 2, station: "A" });
    expect(res.suspecte!.ecartMm).toBeGreaterThan(35);
    expect(res.suspecte!.ecartMm).toBeLessThan(45);
    expect(nomObservation(res.suspecte!.ref)).toBe("distance A → coin 3");
  });
  it("sans assez de surplus autour du coin : pas de coupable nommé, mais le coin douteux", () => {
    const res = calculerDeuxStations(releve(RECTANGLE, [1200, 1500], [2800, 1400], { C: [2000, 2400], fausse: { coin: 2, station: "A", mm: 40 } }))!;
    expect(res.pireEcart).toBeGreaterThan(6);
    expect(res.suspecte).toBeNull();
    expect(res.coinDouteux).toBe(2);
  });
});

describe("deux stations : côtés et cas dégénérés", () => {
  it("le côté imposé à un coin est respecté (correction)", () => {
    const r = releve(RECTANGLE, [1200, 1500], [2800, 1400]);
    const deduit = calculerDeuxStations(r)!;
    const autre = deduit.cotes[2] === "droite" ? "gauche" : "droite";
    r.coins[2].cote = autre;
    const corrige = calculerDeuxStations(r)!;
    expect(corrige.cotes[2]).toBe(autre);
    expect(corrige.coteDeduite[2]).toBe(false);
    expect(distance(corrige.coins[2]!, deduit.coins[2]!)).toBeGreaterThan(1000);
  });
  it("coin aligné avec A et B : avertissement « déplacez une station »", () => {
    const res = calculerDeuxStations(releve(RECTANGLE, [1000, 1000], [2000, 2000]))!;
    const a = res.avertissements.find((x) => x.coin === 0);
    expect(a?.genre).toBe("aligne");
    expect(a?.message).toMatch(/Déplacez une station/);
  });
  it("distances qui ne se rejoignent pas : coin non placé, avertissement", () => {
    const r = releve(RECTANGLE, [1200, 1500], [2800, 1400]);
    r.coins[1].distances = { A: 300, B: 300 };
    const res = calculerDeuxStations(r)!;
    expect(res.coins[1]).toBeNull();
    expect(res.complet).toBe(false);
    expect(res.avertissements.some((x) => x.coin === 1 && x.genre === "sans-croisement")).toBe(true);
    expect(mursDeuxStations(res)).toBeNull();
  });
  it("relevé en cours : coins incomplets ignorés, sans base = null", () => {
    const r = releve(RECTANGLE, [1200, 1500], [2800, 1400]);
    r.coins[3].distances = { A: 2000 };
    const res = calculerDeuxStations(r)!;
    expect(res.coins.filter(Boolean)).toHaveLength(3);
    expect(res.avertissements.some((x) => x.genre === "incomplet")).toBe(true);
    expect(calculerDeuxStations({ ...r, baseMm: null })).toBeNull();
  });
});
