import { describe, expect, it } from "vitest";
import { ajouterCoin, coinsDepuisTrait, ecartFermeture, fermerContour, mursDepuisContour, placerBoutons, reprendreMurs, type Pt } from "./croquis";
import { validerFiche } from "./validation";
import type { FicheSaisie } from "./types";

const toucher = (pts: Pt[]) => {
  let r = { coins: [] as Pt[], ferme: false };
  for (const p of pts) {
    r = ajouterCoin(r.coins, p);
    if (r.ferme) break;
  }
  return r;
};
const directions = (c: Pt[]) => mursDepuisContour(c).map((m) => m.direction).join("");

describe("croquis au toucher (coins un par un)", () => {
  it("rectangle approximatif → 4 murs droits E S O N", () => {
    const r = toucher([{ x: 100, y: 105 }, { x: 600, y: 90 }, { x: 612, y: 400 }, { x: 95, y: 410 }, { x: 110, y: 120 }]);
    expect(r.ferme).toBe(true);
    expect(directions(r.coins)).toBe("ESON");
    for (const [a, b] of r.coins.map((p, i) => [p, r.coins[(i + 1) % r.coins.length]])) expect(a.x === b.x || a.y === b.y).toBe(true);
  });

  it("L tracé dans le sens antihoraire → remis en sens horaire, 6 murs, départ en haut à gauche vers l'est", () => {
    const r = toucher([{ x: 100, y: 100 }, { x: 100, y: 500 }, { x: 500, y: 505 }, { x: 498, y: 300 }, { x: 300, y: 302 }, { x: 302, y: 98 }, { x: 110, y: 110 }]);
    expect(r.ferme).toBe(true);
    expect(r.coins).toHaveLength(6);
    expect(directions(r.coins)).toBe("ESESON");
    expect(r.coins[0].x).toBe(100);
    expect(Math.abs(r.coins[0].y - 100)).toBeLessThan(5);
  });

  it("U → 8 murs", () => {
    const r = toucher([
      { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 200 }, { x: 200, y: 200 }, { x: 200, y: 0 },
      { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }, { x: 10, y: 10 },
    ]);
    expect(r.ferme).toBe(true);
    expect(directions(r.coins)).toBe("ESENESON");
    expect(r.coins).toHaveLength(8);
  });

  it("un toucher dans le prolongement allonge le mur au lieu d'en créer un", () => {
    let r = ajouterCoin([], { x: 0, y: 0 });
    r = ajouterCoin(r.coins, { x: 100, y: 3 });
    r = ajouterCoin(r.coins, { x: 250, y: -4 });
    expect(r.coins).toEqual([{ x: 0, y: 0 }, { x: 250, y: 0 }]);
  });

  it("un toucher trop près du coin précédent est ignoré", () => {
    const r = ajouterCoin([{ x: 0, y: 0 }, { x: 100, y: 0 }], { x: 105, y: 4 });
    expect(r.coins).toHaveLength(2);
  });

  it("le dernier coin peut être mal aligné : la fermeture ajoute le retour à 90°", () => {
    const c = fermerContour([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 30, y: 300 }]);
    expect(c && directions(c)).toBe("ESON");
  });

  it("contour qui se croise ou trop court → refusé", () => {
    expect(fermerContour([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toBeNull();
    expect(fermerContour([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 300 }, { x: 300, y: 300 }, { x: 300, y: -100 }])).toBeNull();
  });
});

describe("croquis au trait continu", () => {
  /** Trait tremblé le long d'une suite de coins. */
  const trait = (coins: Pt[], bruit = 6) => {
    const pts: Pt[] = [];
    let s = 1;
    const alea = () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 2 * bruit; };
    for (let i = 0; i < coins.length - 1; i++) {
      const a = coins[i], b = coins[i + 1];
      for (let t = 0; t < 1; t += 0.04) pts.push({ x: a.x + (b.x - a.x) * t + alea(), y: a.y + (b.y - a.y) * t + alea() });
    }
    pts.push(coins[coins.length - 1]);
    return pts;
  };

  it("L tremblé → 6 murs à angle droit", () => {
    const L = [{ x: 100, y: 100 }, { x: 600, y: 100 }, { x: 600, y: 350 }, { x: 350, y: 350 }, { x: 350, y: 650 }, { x: 100, y: 650 }, { x: 105, y: 110 }];
    const r = coinsDepuisTrait(trait(L));
    expect(r.ferme).toBe(true);
    expect(directions(r.coins)).toBe("ESOSON");
  });

  it("rectangle tremblé → 4 murs", () => {
    const r = coinsDepuisTrait(trait([{ x: 100, y: 100 }, { x: 700, y: 100 }, { x: 700, y: 500 }, { x: 100, y: 500 }, { x: 100, y: 110 }], 8));
    expect(r.ferme).toBe(true);
    expect(directions(r.coins)).toBe("ESON");
  });

  it("trait ouvert (pas revenu au départ) → coins gardés, contour encore ouvert", () => {
    const r = coinsDepuisTrait(trait([{ x: 100, y: 100 }, { x: 600, y: 100 }, { x: 600, y: 400 }]));
    expect(r.ferme).toBe(false);
    expect(r.coins.length).toBe(3);
  });
});

describe("du croquis à la fiche", () => {
  it("les murs produits forment une fiche VALIDE (nombre pair, 90°) une fois mesurés", () => {
    const r = toucher([{ x: 100, y: 100 }, { x: 600, y: 100 }, { x: 600, y: 350 }, { x: 350, y: 350 }, { x: 350, y: 650 }, { x: 100, y: 650 }, { x: 100, y: 110 }]);
    const murs = mursDepuisContour(r.coins);
    const mm = [5000, 2500, 2500, 3000, 2500, 5500];
    const fiche: FicheSaisie = {
      type: "CUISINE", nom: "Essai", hauteurPlafond: { mm: null, etat: "NON_MESUREE" }, elements: [],
      murs: murs.map((m, i) => ({ ref: `m${i}`, direction: m.direction, longueur: { mm: mm[i], etat: "CONFIRMEE" } })),
    };
    expect(validerFiche(fiche).erreurs).toEqual([]);
    expect(ecartFermeture(fiche.murs.map((m) => ({ direction: m.direction, mm: m.longueur.mm })))).toEqual({ estOuest: 0, nordSud: 0 });
  });

  it("écart de fermeture : ce qu'il manque sur chaque axe ; null tant qu'une mesure manque", () => {
    expect(ecartFermeture([{ direction: "E", mm: 4000 }, { direction: "S", mm: 3000 }, { direction: "O", mm: 3960 }, { direction: "N", mm: 3000 }])).toEqual({ estOuest: 40, nordSud: 0 });
    expect(ecartFermeture([{ direction: "E", mm: 4000 }, { direction: "S", mm: null }, { direction: "O", mm: 3960 }, { direction: "N", mm: 3000 }])).toBeNull();
  });

  it("redessiner garde les murs au même rang et de même direction (mesure et photos conservées)", () => {
    let n = 0;
    const { refs } = reprendreMurs(
      [{ ref: "a", direction: "E" }, { ref: "b", direction: "S" }, { ref: "c", direction: "O" }, { ref: "d", direction: "N" }],
      [{ direction: "E", longueurDessin: 1 }, { direction: "S", longueurDessin: 1 }, { direction: "E", longueurDessin: 1 }, { direction: "S", longueurDessin: 1 }, { direction: "O", longueurDessin: 1 }, { direction: "N", longueurDessin: 1 }],
      () => `n${++n}`,
    );
    expect(refs).toEqual(["a", "b", "n1", "n2", "n3", "n4"]);
  });
});

describe("boutons des murs sur le dessin", () => {
  it("aucun chevauchement, même dans l'angle rentrant d'un L serré, et tout reste dans le dessin", () => {
    const c = [{ x: 150, y: 150 }, { x: 850, y: 150 }, { x: 850, y: 420 }, { x: 450, y: 420 }, { x: 450, y: 850 }, { x: 150, y: 850 }];
    const murs = c.map((a, i) => ({ a, b: c[(i + 1) % c.length] }));
    const r = 62; // bouton de 44 px sur un dessin de 358 px
    const pos = placerBoutons(murs, r).flatMap((p) => [p.mesure, p.photo]);
    for (let i = 0; i < pos.length; i++) {
      expect(pos[i].x).toBeGreaterThanOrEqual(r - 0.01);
      expect(pos[i].x).toBeLessThanOrEqual(1000 - r + 0.01);
      for (let j = i + 1; j < pos.length; j++) expect(Math.hypot(pos[i].x - pos[j].x, pos[i].y - pos[j].y)).toBeGreaterThanOrEqual(2 * r * 1.1);
    }
  });
});
