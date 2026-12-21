import { describe, expect, it } from "vitest";
import { libelleStock, MM_PAR_PI, optimiserCoupes, STOCKS_DEFAUT_MM, type PieceDemandee } from "./liste-coupe";

const pi = (x: number) => Math.round(x * MM_PAR_PI);

/** Chaque barre respecte sa longueur (pièces + traits) et chaque pièce demandée est coupée une fois. */
function verifier(pieces: PieceDemandee[], r: ReturnType<typeof optimiserCoupes>, trait: number) {
  for (const b of r.barres) {
    const occupe = b.coupes.reduce((s, c) => s + c.longueurMm, 0) + Math.max(0, b.coupes.length - 1) * trait;
    expect(occupe).toBeLessThanOrEqual(b.stockMm);
    // Positions croissantes, sans chevauchement.
    b.coupes.forEach((c, i) => { if (i) expect(c.positionMm).toBeGreaterThanOrEqual(b.coupes[i - 1].positionMm + b.coupes[i - 1].longueurMm + trait); });
  }
  const demande = pieces.reduce((s, p) => s + p.longueurMm * (p.quantite ?? 1), 0);
  expect(r.totalPiecesMm).toBe(demande);
}

describe("optimiserCoupes", () => {
  it("six pièces de 4 pi dans des longueurs de 8 pi, sans trait : 3 longueurs (optimum)", () => {
    const pieces = [{ libelle: "Plinthe", longueurMm: pi(4), quantite: 6 }];
    const r = optimiserCoupes(pieces, { stocksMm: [pi(8)], traitMm: 0 });
    expect(r.barres).toHaveLength(3);
    expect(r.methode).toBe("exact");
    expect(r.rendementPct).toBe(100);
    verifier(pieces, r, 0);
  });

  it("le trait de scie compte : deux pièces de 4 pi n'entrent plus dans 8 pi avec 3 mm de trait si elles font 4 pi + 2 mm", () => {
    const pieces = [{ libelle: "Cadrage", longueurMm: pi(4) + 2, quantite: 2 }];
    expect(optimiserCoupes(pieces, { stocksMm: [pi(8)], traitMm: 3 }).barres).toHaveLength(2);
    // 4 pi pile avec 3 mm de trait : 3 mm de trop ; 2 mm de moins chacune : elles entrent.
    expect(optimiserCoupes([{ libelle: "x", longueurMm: pi(4), quantite: 2 }], { stocksMm: [pi(8)], traitMm: 3 }).barres).toHaveLength(2);
    expect(optimiserCoupes([{ libelle: "x", longueurMm: pi(4) - 2, quantite: 2 }], { stocksMm: [pi(8)], traitMm: 3 }).barres).toHaveLength(1);
  });

  it("choisit la combinaison de longueurs la moins chère (optimum connu : 12 + 8 plutôt que 16 + 8)", () => {
    // 7 + 5 = 12 pi pile, 6 pi seule dans 8 pi : 20 pi achetés.
    const pieces = [
      { libelle: "A", longueurMm: pi(7) },
      { libelle: "B", longueurMm: pi(5) },
      { libelle: "C", longueurMm: pi(6) },
    ];
    const r = optimiserCoupes(pieces, { traitMm: 0 });
    expect(r.totalAcheteMm).toBe(pi(12) + pi(8));
    verifier(pieces, r, 0);
  });

  it("bin packing classique : optimum 4 longueurs de 10 unités (pièces 6,6,5,5,4,4,4,3,2,1)", () => {
    // Somme = 40 → au moins 4 longueurs de 10 ; 6+4, 6+4, 5+5, 4+3+2+1.
    const u = 300;
    const pieces = [6, 6, 5, 5, 4, 4, 4, 3, 2, 1].map((x, i) => ({ libelle: `P${i}`, longueurMm: x * u }));
    const r = optimiserCoupes(pieces, { stocksMm: [10 * u], traitMm: 0 });
    expect(r.barres).toHaveLength(4);
    verifier(pieces, r, 0);
  });

  it("grande liste (heuristique) : atteint l'optimum connu", () => {
    // 20 × 8 pi + 20 × 4 pi = 240 pi → 15 longueurs de 16 pi au minimum, atteint (8+8, puis 4+4+4+4).
    const pieces = [
      { libelle: "A", longueurMm: pi(8), quantite: 20 },
      { libelle: "B", longueurMm: pi(4), quantite: 20 },
    ];
    const r = optimiserCoupes(pieces, { stocksMm: [pi(16)], traitMm: 0 });
    expect(r.methode).toBe("heuristique");
    expect(r.barres).toHaveLength(15);
    verifier(pieces, r, 0);
  });

  it("grande liste difficile : au plus une longueur de plus que la borne inférieure", () => {
    // 10 × (7 + 5 + 4 pi) = 16 pi pile chaque fois : borne = 10 longueurs de 16 pi.
    const pieces = [
      { libelle: "A", longueurMm: pi(7), quantite: 10 },
      { libelle: "B", longueurMm: pi(5), quantite: 10 },
      { libelle: "C", longueurMm: pi(4), quantite: 10 },
    ];
    const r = optimiserCoupes(pieces, { stocksMm: [pi(16)], traitMm: 0 });
    expect(r.barres.length).toBeLessThanOrEqual(11);
    verifier(pieces, r, 0);
  });

  it("heuristique avec plusieurs longueurs : jamais pire que tout en 16 pi, chaque barre ramenée au plus court", () => {
    const pieces = [
      { libelle: "Plinthe mur 1", longueurMm: 3210, quantite: 3 },
      { libelle: "Plinthe mur 2", longueurMm: 980, quantite: 4 },
      { libelle: "Jambage", longueurMm: 2100, quantite: 6, onglets: 1 as const },
      { libelle: "Linteau", longueurMm: 940, quantite: 3, onglets: 2 as const },
    ];
    const r = optimiserCoupes(pieces, { traitMm: 3 });
    const tout16 = optimiserCoupes(pieces, { stocksMm: [STOCKS_DEFAUT_MM[2]], traitMm: 3 });
    expect(r.totalAcheteMm).toBeLessThanOrEqual(tout16.totalAcheteMm);
    for (const b of r.barres) {
      const occ = b.coupes.reduce((s, c) => s + c.longueurMm, 0) + (b.coupes.length - 1) * 3;
      const plusCourt = STOCKS_DEFAUT_MM.find((s) => occ <= s);
      expect(b.stockMm).toBe(plusCourt);
    }
    expect(r.barres.flatMap((b) => b.coupes).filter((c) => c.onglets === 2)).toHaveLength(3);
    verifier(pieces, r, 3);
  });

  it("pièce plus longue que 16 pi : aboutée en morceaux ; refusée si le joint n'est pas permis", () => {
    const r = optimiserCoupes([{ libelle: "Plinthe du salon", longueurMm: pi(22), onglets: 2 }], { traitMm: 0 });
    expect(r.aboutees).toEqual(["Plinthe du salon"]);
    const morceaux = r.barres.flatMap((b) => b.coupes);
    expect(morceaux.reduce((s, c) => s + c.longueurMm, 0)).toBe(pi(22));
    expect(morceaux.every((c) => c.partie?.sur === 2)).toBe(true);
    // Les onglets restent aux bouts de la pièce entière.
    expect(morceaux.reduce((s, c) => s + c.onglets, 0)).toBe(2);
    const refus = optimiserCoupes([{ libelle: "Comptoir", longueurMm: pi(18), jointPermis: false }]);
    expect(refus.barres).toHaveLength(0);
    expect(refus.erreurs[0]).toContain("Comptoir");
  });

  it("chutes et marge de bout", () => {
    const r = optimiserCoupes([{ libelle: "A", longueurMm: 2000 }], { stocksMm: [pi(8)], traitMm: 3, margeBoutMm: 20 });
    expect(r.barres[0].coupes[0].positionMm).toBe(20);
    expect(r.barres[0].chuteMm).toBe(pi(8) - 20 - 2000 - 3);
    expect(r.barres[0].chuteUtile).toBe(true);
  });

  it("libellés des longueurs", () => {
    expect(libelleStock(pi(8))).toBe("8 pi");
    expect(libelleStock(pi(8.5))).toBe("8 pi 6 po");
  });
});
