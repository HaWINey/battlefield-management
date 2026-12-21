import { describe, expect, it } from "vitest";
import { calculerPlan } from "../geometrie";
import type { ElementSaisie, FicheSaisie } from "../types";
import { dupliquerSaisie, gabaritVersSaisie, lireContenuGabarit, miroirSaisie, saisieVersGabarit, tournerSaisie } from "./transformations";
import { nm, ok, porte, rectangle } from "./fixtures.test-utils";
import type { ElementEtendu } from "./commun";

const ilot = (x: number, y: number, extra: Partial<ElementSaisie> = {}): ElementSaisie => ({
  ref: "i1", type: "ILOT", murRef: null, position: nm, x: ok(x), y: ok(y), rotation: null,
  largeur: ok(1800), profondeur: ok(900), hauteur: ok(914), hauteurSol: ok(0), ...extra,
});

const avecDiagonale = (s: FicheSaisie): FicheSaisie => ({ ...s, controles: [{ ref: "c1", deMurRef: "m1", aMurRef: "m3", longueur: ok(5000) }] });

describe("dupliquer", () => {
  it("donne des identifiants neufs et refait les liens", () => {
    let n = 0;
    const s = avecDiagonale(rectangle("A", 3000, 4000, {}, [porte("p1", "m2", 1000), { ...porte("p2", "m2", 0), relation: "A_DROITE_DE", referenceRef: "p1", position: nm }]));
    const d = dupliquerSaisie(s, { nouvelleRef: () => `n${++n}`, nom: "Copie" });
    expect(d.nom).toBe("Copie");
    expect(d.murs.map((m) => m.ref)).toEqual(["n1", "n2", "n3", "n4"]);
    expect(d.elements.map((e) => e.ref)).toEqual(["n5", "n6"]);
    expect(d.elements[0].murRef).toBe("n2");
    expect(d.elements[1].referenceRef).toBe("n5");
    expect(d.controles?.[0]).toMatchObject({ deMurRef: "n1", aMurRef: "n3" });
    // L'original n'est pas touché.
    expect(s.murs[0].ref).toBe("m1");
  });
});

describe("miroir gauche-droite", () => {
  const s = avecDiagonale(rectangle("A", 3000, 4000, {}, [porte("p1", "m2", 1000)]));
  const { saisie: r, avertissements } = miroirSaisie(s, "gauche-droite");

  it("inverse l'ordre des murs et retourne leurs directions", () => {
    expect(r.murs.map((m) => m.ref)).toEqual(["m4", "m3", "m2", "m1"]);
    expect(r.murs.map((m) => m.direction)).toEqual(["S", "O", "N", "E"]);
    expect(avertissements).toEqual([]);
  });

  it("reporte la porte depuis l'autre bout du mur", () => {
    expect(r.elements[0].position).toEqual(ok(2190));
    // Dans le plan : x retourné, même hauteur.
    const plan = calculerPlan(r);
    const e = plan.elements.find((x) => x.ref === "p1")!;
    const ys = [e.coins[0][1], e.coins[1][1]].map(Math.round).sort((a, b) => a - b);
    expect(ys).toEqual([1000, 1810]);
    expect(Math.round(e.coins[0][0])).toBe(-3000);
  });

  it("remet les diagonales sur les mêmes coins", () => {
    expect(r.controles?.[0]).toMatchObject({ deMurRef: "m4", aMurRef: "m2" });
    const plan = calculerPlan(r);
    // Pièce à diagonale : coins calculés par le moteur (à la fraction de mm près).
    const coin = (ref: string) => plan.murs.find((m) => m.ref === ref)!.debut.map((v) => Math.round(v) || 0);
    expect(coin("m4")).toEqual([0, 0]);
    expect(coin("m2")).toEqual([-3000, 4000]);
  });

  it("deux miroirs rendent la pièce de départ", () => {
    expect(miroirSaisie(r, "gauche-droite").saisie).toEqual(s);
  });

  it("échange coin, gauche / droite et pentures", () => {
    const e: ElementEtendu = { ...porte("p", "m1", 0), position: nm, coin: "DEBUT", relation: "A_GAUCHE_DE", referenceRef: "q", charniere: "DEBUT", ouvreVers: "INTERIEUR" };
    const out = miroirSaisie(rectangle("A", 3000, 4000, {}, [e]), "gauche-droite").saisie.elements[0] as ElementEtendu;
    expect(out).toMatchObject({ coin: "FIN", relation: "A_DROITE_DE", charniere: "FIN", ouvreVers: "INTERIEUR" });
  });

  it("mur pas mesuré : la position devient « non mesurée » avec un avertissement", () => {
    const t = miroirSaisie(rectangle("A", 3000, 4000, { m2: { longueur: nm } }, [porte("p1", "m2", 1000)]), "gauche-droite");
    expect(t.saisie.elements[0].position).toEqual({ mm: null, etat: "NON_MESUREE" });
    expect(t.avertissements.join(" ")).toMatch(/pas mesuré/);
  });

  it("état de la nouvelle position : le moins sûr de la position, du mur et de la largeur", () => {
    const t = miroirSaisie(rectangle("A", 3000, 4000, { m2: { longueur: { mm: 4000, etat: "ESTIMEE" } } }, [porte("p1", "m2", 1000)]), "gauche-droite");
    expect(t.saisie.elements[0].position).toEqual({ mm: 2190, etat: "ESTIMEE" });
  });

  it("îlot : retourné et repris depuis un coin qui garde x / y positifs", () => {
    const t = miroirSaisie(rectangle("A", 3000, 4000, {}, [ilot(500, 1000)]), "gauche-droite");
    expect(t.saisie.murs[0].ref).toBe("m1");
    expect(t.saisie.elements[0]).toMatchObject({ x: ok(700), y: ok(1000), rotation: null });
    const plan = calculerPlan(t.saisie);
    expect(plan.elements[0].coins[0]).toEqual([700, 1000]);
  });
});

describe("miroir haut-bas", () => {
  it("échange est et ouest, garde nord et sud, mesure depuis l'autre bout", () => {
    const s = rectangle("A", 3000, 4000, {}, [porte("p1", "m1", 500)]);
    const r = miroirSaisie(s, "haut-bas").saisie;
    expect(r.murs.map((m) => [m.ref, m.direction])).toEqual([["m4", "N"], ["m3", "E"], ["m2", "S"], ["m1", "O"]]);
    expect(r.elements[0].position.mm).toBe(3000 - 500 - 810);
  });

  it("cap d'un mur en biais : θ devient 180° − θ", () => {
    const s = rectangle("A", 3000, 4000, { m1: { cap: 10 } });
    const r = miroirSaisie(s, "haut-bas").saisie;
    expect(r.murs.find((m) => m.ref === "m1")!.cap).toBe(170);
    const lr = miroirSaisie(s, "gauche-droite").saisie;
    expect(lr.murs.find((m) => m.ref === "m1")!.cap).toBe(350);
  });
});

describe("rotation", () => {
  it("par 90° : directions suivantes, positions sur les murs inchangées", () => {
    const s = rectangle("A", 3000, 4000, {}, [porte("p1", "m2", 1000)]);
    const r = tournerSaisie(s, 90).saisie;
    expect(r.murs.map((m) => m.direction)).toEqual(["S", "O", "N", "E"]);
    expect(r.elements[0].position).toEqual(ok(1000));
    expect(tournerSaisie(s, 360).saisie).toBe(s);
  });

  it("par 90° avec un îlot : l'îlot tourne avec la pièce", () => {
    const s = rectangle("A", 3000, 4000, {}, [ilot(500, 1000)]);
    const { saisie: r, avertissements } = tournerSaisie(s, 90);
    expect(avertissements).toEqual([]);
    expect(r.murs.map((m) => m.ref)).toEqual(["m4", "m1", "m2", "m3"]);
    expect(r.elements[0]).toMatchObject({ x: ok(2100), y: ok(500), rotation: 90 });
    expect(calculerPlan(r).elements[0].coins).toEqual([[2100, 500], [3000, 500], [3000, 2300], [2100, 2300]]);
  });

  it("angle libre : caps posés comme angles connus, avec un avertissement", () => {
    const { saisie: r, avertissements } = tournerSaisie(rectangle("A", 3000, 4000), 30);
    expect(r.murs.map((m) => m.cap)).toEqual([30, 120, 210, 300]);
    expect(r.murs.every((m) => m.capFixe)).toBe(true);
    expect(r.murs.map((m) => m.direction)).toEqual(["E", "S", "O", "N"]);
    expect(avertissements.length).toBeGreaterThan(0);
  });
});

describe("gabarits", () => {
  const s: FicheSaisie = {
    ...avecDiagonale(rectangle("Salle de bain type", 1500, 2400, { m1: { note: "fissure chez M. Untel" } }, [{ ...porte("p1", "m2", 300), note: "porte du client" }])),
    notes: "Client absent, clé sous le tapis",
  };

  it("retire toutes les notes et rend les identifiants neutres", () => {
    const g = saisieVersGabarit(s, "SDB 5 x 8");
    expect(g.version).toBe(1);
    expect(g.saisie.nom).toBe("SDB 5 x 8");
    expect(g.saisie.notes).toBeNull();
    expect(g.saisie.murs.map((m) => m.ref)).toEqual(["m1", "m2", "m3", "m4"]);
    expect(g.saisie.murs.every((m) => m.note === null)).toBe(true);
    expect(g.saisie.elements[0]).toMatchObject({ ref: "e1", murRef: "m2", note: null });
    expect(g.saisie.controles?.[0]).toMatchObject({ ref: "c1", deMurRef: "m1", aMurRef: "m3", note: null });
    expect(JSON.stringify(g)).not.toMatch(/Untel|client|clé/);
    // Les mesures restent.
    expect(g.saisie.murs[0].longueur).toEqual(ok(1500));
  });

  it("gabarit → nouvelle saisie avec des identifiants neufs", () => {
    let n = 0;
    const neuve = gabaritVersSaisie(saisieVersGabarit(s), { nouvelleRef: () => `x${++n}`, nom: "Salle de bain du haut" });
    expect(neuve.nom).toBe("Salle de bain du haut");
    expect(neuve.murs[0].ref).toBe("x1");
    expect(neuve.elements[0].murRef).toBe("x2");
  });

  it("lecture prudente du contenu enregistré", () => {
    expect(lireContenuGabarit(saisieVersGabarit(s))).not.toBeNull();
    expect(lireContenuGabarit({ version: 2, saisie: {} })).toBeNull();
    expect(lireContenuGabarit("n'importe quoi")).toBeNull();
    expect(lireContenuGabarit({ version: 1, saisie: { type: "CUISINE", nom: "x", murs: [] } })).toBeNull();
  });
});
