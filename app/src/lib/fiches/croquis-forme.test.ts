import { describe, expect, it } from "vitest";
import { ajouterDecroche, ajouterRedan, coinsDepuisMurs, deplacerCoin, mesuresPiece, mursDepuisContour, orthogonaliser, placerPlus, reassocierMurs, retirerCoin, type Pt } from "./croquis";

const RECT: Pt[] = [{ x: 100, y: 100 }, { x: 700, y: 100 }, { x: 700, y: 500 }, { x: 100, y: 500 }];
const L: Pt[] = [{ x: 100, y: 100 }, { x: 700, y: 100 }, { x: 700, y: 350 }, { x: 400, y: 350 }, { x: 400, y: 600 }, { x: 100, y: 600 }];
const dirs = (c: Pt[]) => mursDepuisContour(c).map((m) => m.direction).join("");
const segs = (c: Pt[], refs?: string[]) => c.map((a, i) => ({ ref: refs?.[i] ?? `m${i}`, a, b: c[(i + 1) % c.length] }));

describe("un seul « + » par mur", () => {
  it("chaque bouton reste sur (ou tout près de) son mur et aucun ne se touche, même avec un mur court", () => {
    const decroche: Pt[] = [{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 130 }, { x: 540, y: 130 }, { x: 540, y: 100 }, { x: 900, y: 100 }, { x: 900, y: 600 }, { x: 100, y: 600 }];
    for (const c of [RECT, L, decroche]) {
      const r = 22;
      const p = placerPlus(segs(c), r);
      for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y)).toBeGreaterThanOrEqual(2 * r);
      // Sur le mur (au plus 2,5 r vers l'intérieur).
      segs(c).forEach((s, i) => {
        const h = Math.abs(s.a.y - s.b.y) < 0.5;
        const ecart = h ? Math.abs(p[i].y - s.a.y) : Math.abs(p[i].x - s.a.x);
        expect(ecart).toBeLessThanOrEqual(2.5 * r + 0.01);
      });
    }
  });
});

describe("corriger la forme", () => {
  it("déplacer un coin garde les angles droits ; les murs qui ne bougent pas gardent leur identité et leur mesure", () => {
    const n = deplacerCoin(L, 3, { x: 450, y: 350 })!; // le coin rentrant glisse de 50 vers l'est
    expect(dirs(n)).toBe("ESOSON");
    const r = reassocierMurs(segs(L), segs(n));
    expect(r.disparus).toEqual([]);
    expect(r.refs).toEqual(["m0", "m1", "m2", "m3", "m4", "m5"]);
    expect(r.inchange).toEqual([true, true, false, true, false, true]); // le mur 4 a seulement glissé : même longueur
  });
  it("ajouter un décroché à un rectangle → 6 murs, les deux murs voisins non touchés restent identiques", () => {
    const n = ajouterDecroche(RECT, 2, 0.5, 100)!; // sur le mur du bas (vers l'ouest)
    expect(n).not.toBeNull();
    expect(n.length).toBe(6);
    const r = reassocierMurs(segs(RECT), segs(n));
    expect(r.disparus).toEqual([]);
    expect(r.refs.filter(Boolean).sort()).toEqual(["m0", "m1", "m2", "m3"]);
    expect(r.inchange[r.refs.indexOf("m0")]).toBe(true);
    expect(r.inchange[r.refs.indexOf("m1")]).toBe(true);
    expect(r.inchange[r.refs.indexOf("m3")]).toBe(false); // raccourci par le décroché
  });
  it("redan (cheminée) au milieu d'un mur → 4 murs de plus, les bouts du mur ne bougent pas, la pièce perd la saillie", () => {
    const n = ajouterRedan(RECT, 0, 0.5, 120, 60)!; // mur du haut, saillie vers la pièce
    expect(n.length).toBe(8);
    expect(dirs(n)).toBe("ESENESON");
    for (const p of RECT) expect(n.some((q) => q.x === p.x && q.y === p.y)).toBe(true);
    expect(n.filter((q) => q.y === 160).map((q) => q.x)).toEqual([340, 460]);
    const r = reassocierMurs(segs(RECT), segs(n));
    expect(r.disparus).toEqual([]);
    expect(r.inchange[r.refs.indexOf("m1")]).toBe(true);
    expect(r.inchange[r.refs.indexOf("m0")]).toBe(false); // le mur est coupé : à remesurer
  });
  it("niche : profondeur négative, la pièce gagne le renfoncement ; redan impossible refusé", () => {
    const n = ajouterRedan(RECT, 0, 0.5, 120, -60)!;
    expect(n.length).toBe(8);
    expect(Math.min(...n.map((q) => q.y))).toBe(40);
    expect(ajouterRedan(RECT, 0, 0.5, 700, 60)).toBeNull(); // plus large que le mur
    expect(ajouterRedan(RECT, 0, 0.5, 120, 500)).toBeNull(); // traverserait le mur d'en face
    // Près d'un coin : ramené à l'intérieur du mur.
    expect(ajouterRedan(RECT, 0, 0.02, 120, 60)!.length).toBe(8);
  });
  it("retirer le coin rentrant d'un L → rectangle ; les murs du bras disparaissent (à signaler)", () => {
    const n = retirerCoin(L, 3)!;
    expect(dirs(n)).toBe("ESON");
    const r = reassocierMurs(segs(L), segs(n));
    expect(r.disparus.sort()).toEqual(["m2", "m3"]);
    expect(r.refs).toEqual(["m0", "m1", "m4", "m5"]);
  });
  it("longueurs dessinées arrondies (contour qui ne ferme pas d'une unité) : remis d'équerre, le coin se retire quand même", () => {
    const d = ajouterDecroche(RECT, 0, 0.6, 37.4)!;
    const murs = mursDepuisContour(d); // longueurs ARRONDIES
    const brut = coinsDepuisMurs(murs.map((m) => ({ direction: m.direction, longueur: m.longueurDessin + 0.7 }))).slice(0, murs.length);
    expect(retirerCoin(brut, 2)).toBeNull(); // sans remise d'équerre : refusé (le défaut vu au banc)
    const ok = retirerCoin(orthogonaliser(brut, murs.map((m) => m.direction)), 2);
    expect(ok && mursDepuisContour(ok).map((m) => m.direction).join("")).toBe("ESON");
  });
  it("retirer un coin d'un rectangle est refusé (une pièce garde au moins 4 murs)", () => {
    expect(retirerCoin(RECT, 1)).toBeNull();
  });
  it("un déplacement qui fait se croiser les murs est refusé", () => {
    expect(deplacerCoin(L, 3, { x: 400, y: 50 })).toBeNull();
  });
});

describe("superficie et périmètre", () => {
  it("L mesuré qui se referme : pi², m², pi linéaires, murs × plafond", () => {
    // 16' × 14' moins 8' × 7' = 224 − 56 = 168 pi² ; périmètre 60'.
    const p = (pi: number) => Math.round(pi * 304.8);
    const r = mesuresPiece([
      { direction: "E", mm: p(16) }, { direction: "S", mm: p(7) }, { direction: "O", mm: p(8) },
      { direction: "S", mm: p(7) }, { direction: "O", mm: p(8) }, { direction: "N", mm: p(14) },
    ], p(8))!;
    expect(r.pi2).toBeCloseTo(168, 0);
    expect(r.m2).toBeCloseTo(15.6, 1);
    expect(r.perimetrePi).toBeCloseTo(60, 1);
    expect(r.mursPi2).toBeCloseTo(480, 0);
  });
  it("contour qui ne se referme pas, ou mur non mesuré : rien (jamais un chiffre faux)", () => {
    expect(mesuresPiece([{ direction: "E", mm: 3000 }, { direction: "S", mm: 2000 }, { direction: "O", mm: 2950 }, { direction: "N", mm: 2000 }], 2400)).toBeNull();
    expect(mesuresPiece([{ direction: "E", mm: 3000 }, { direction: "S", mm: null }, { direction: "O", mm: 3000 }, { direction: "N", mm: 2000 }], 2400)).toBeNull();
  });
  it("sans hauteur de plafond : plancher et périmètre, pas de surface de murs", () => {
    const r = mesuresPiece([{ direction: "E", mm: 3000 }, { direction: "S", mm: 2000 }, { direction: "O", mm: 3002 }, { direction: "N", mm: 2000 }], null)!;
    expect(r.m2).toBeCloseTo(6, 1);
    expect(r.mursPi2).toBeNull();
  });
});
