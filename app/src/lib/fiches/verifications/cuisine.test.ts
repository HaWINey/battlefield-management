import { describe, expect, it } from "vitest";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";
import { po } from "./commun";
import { meilleureCombinaison, placeParMur, verifierCuisine } from "./cuisine";

const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number | null): MurSaisie => ({ ref, direction, longueur: mm === null ? NON_MESUREE : c(mm) });
const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  murRef: null, position: NON_MESUREE, largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, ...p,
});
const cuisine = (elements: ElementSaisie[], murs?: MurSaisie[]): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: c(2440),
  murs: murs ?? [mur("m1", "E", 4000), mur("m2", "S", 3000), mur("m3", "O", 4000), mur("m4", "N", 3000)],
  elements,
});

describe("caissons standards et fileurs", () => {
  it("101 po entre deux murs : 36 + 36 + 27, 2 po de fileur (1 po à chaque bout)", () => {
    const r = meilleureCombinaison(po(101), 2);
    expect(r.caissonsPo).toEqual([36, 36, 27]);
    expect(r.fileurMm).toBe(50);
    expect(r.fileurParBoutMm).toBe(25);
    // 100 po : le fileur minimal de 1/2 po à chaque bout fait perdre un cran (36 + 36 + 24).
    expect(meilleureCombinaison(po(100), 2).caissonsPo).toEqual([36, 36, 24]);
  });

  it("36 po pile entre deux murs : le fileur minimal oblige à prendre 33 po", () => {
    const r = meilleureCombinaison(po(36), 2);
    expect(r.caissonsPo).toEqual([33]);
    expect(r.fileurMm).toBe(76);
  });

  it("36 po entre deux ouvertures (sans mur) : un caisson de 36, aucun fileur", () => {
    expect(meilleureCombinaison(po(36), 0)).toMatchObject({ caissonsPo: [36], fileurMm: 0, fileurParBoutMm: null });
  });

  it("préfère le moins de caissons à longueur égale, et ne propose rien sous 9 po", () => {
    expect(meilleureCombinaison(po(72), 0).caissonsPo).toEqual([36, 36]);
    expect(meilleureCombinaison(po(8), 0)).toMatchObject({ caissonsPo: [], fileurMm: po(8) });
    // Largeurs restreintes (fabricant qui n'offre que 12, 24 et 36 po).
    expect(meilleureCombinaison(po(60), 0, [36, 24, 12]).caissonsPo).toEqual([36, 24]);
  });
});

describe("longueur disponible par mur", () => {
  it("retire les portes avec leur cadrage et le coin pris par la rangée voisine", () => {
    const porte = el({ ref: "p", type: "PORTE", murRef: "m3", position: c(1000), largeur: c(810) });
    const places = placeParMur(cuisine([porte]));
    const m1 = places.find((p) => p.murRef === "m1")!;
    // Coin entre le mur 4 et le mur 1 : pris par la rangée du mur 4 (24 po de profondeur).
    expect(m1.bas).toEqual([{ debutMm: 610, finMm: 4000, longueurMm: 3390, boutsContreMur: 2 }]);
    const m3 = places.find((p) => p.murRef === "m3")!;
    expect(m3.bas).toHaveLength(2);
    expect(m3.bas[0]).toMatchObject({ debutMm: 610, finMm: 936 });
    expect(m3.bas[1]).toMatchObject({ debutMm: 1874, finMm: 4000, boutsContreMur: 1 });
  });

  it("une fenêtre basse bloque le bas ; une fenêtre haute ne bloque que le haut", () => {
    const fen = (allege: number) => el({ ref: "f", type: "FENETRE", murRef: "m1", position: c(1500), largeur: c(900), hauteurSol: c(allege) });
    const haute = placeParMur(cuisine([fen(1100)])).find((p) => p.murRef === "m1")!;
    expect(haute.bas).toHaveLength(1);
    expect(haute.haut).toHaveLength(2);
    const basse = placeParMur(cuisine([fen(600)])).find((p) => p.murRef === "m1")!;
    expect(basse.bas).toHaveLength(2);
  });

  it("propose les fileurs dans le rapport et signale les murs non mesurés", () => {
    const r = verifierCuisine(cuisine([], [mur("m1", "E", 4000), mur("m2", "S", null), mur("m3", "O", 4000), mur("m4", "N", 3000)]));
    expect(r.manquantes.some((m) => m.id === "cuisine:murs")).toBe(true);
    const k = r.constats.find((x) => x.id.startsWith("fileurs:m1"))!;
    expect(k.phrase).toMatch(/→ 36 \+ 36 \+ 36/);
    expect(k.lignes[0]).toMatchObject({ code: "FILEUR", unite: "unité" });
  });
});

describe("évier sous la fenêtre", () => {
  const fenetre = (o: Partial<ElementSaisie> = {}) => el({ ref: "f", type: "FENETRE", murRef: "m1", position: c(1500), largeur: c(900), hauteurSol: c(1067), ...o });
  const evier = (pos: number) => el({ ref: "e", type: "EVIER", murRef: "m1", position: c(pos), largeur: c(760), profondeur: c(610) });

  it("décalé de 1 1/8 po : à surveiller ; de 5 1/8 po : à corriger avec main-d'œuvre proposée", () => {
    const peu = verifierCuisine(cuisine([fenetre(), evier(1600)])).constats.find((x) => x.id === "centrage:f")!;
    expect(peu.gravite).toBe("surveiller");
    expect(peu.valeurMm).toBe(30);
    expect(peu.phrase).toMatch(/décalé de 1 1\/8 po vers la fin du mur/);
    const beaucoup = verifierCuisine(cuisine([fenetre(), evier(1700)])).constats.find((x) => x.id === "centrage:f")!;
    expect(beaucoup.gravite).toBe("corriger");
    expect(beaucoup.lignes[0]).toMatchObject({ code: "MO_DEPLACEMENT_EVIER", unite: "h" });
    expect(beaucoup.details.join(" ")).toMatch(/Caisson d'évier de 36 po centré/);
  });

  it("centré à moins de 1/2 po : correct", () => {
    expect(verifierCuisine(cuisine([fenetre(), evier(1570)])).constats.find((x) => x.id === "centrage:f")!.gravite).toBe("ok");
  });

  it("pas de hauteur d'allège : centrage impossible (mesure manquante)", () => {
    const r = verifierCuisine(cuisine([fenetre({ hauteurSol: NON_MESUREE }), evier(1600)]));
    expect(r.constats.some((x) => x.id === "centrage:f")).toBe(false);
    expect(r.manquantes.find((m) => m.id === "allege:f")!.message).toMatch(/^Pas de hauteur d'allège : centrage de l'évier impossible/);
  });

  it("allège sous le comptoir : à corriger", () => {
    const k = verifierCuisine(cuisine([fenetre({ hauteurSol: c(850) }), evier(1570)])).constats.find((x) => x.id === "allege:f")!;
    expect(k.gravite).toBe("corriger");
    expect(k.phrase).toMatch(/plus basse que le comptoir/);
  });
});

describe("retombée", () => {
  const retombee = (libre: number | null, prof: number | null = 400) => el({ ref: "r", type: "RETOMBEE", murRef: "m1", position: c(0), largeur: c(2400), profondeur: prof === null ? NON_MESUREE : c(prof), hauteurSol: libre === null ? NON_MESUREE : c(libre) });

  it("84 po libres : armoires de 30 po ; 75 po : 18 po à surveiller ; 57 po : aucune", () => {
    expect(verifierCuisine(cuisine([retombee(2134)])).constats.find((x) => x.id === "retombee:r")!.phrase).toMatch(/30 po au plus/);
    const moyen = verifierCuisine(cuisine([retombee(1900)])).constats.find((x) => x.id === "retombee:r")!;
    expect(moyen.gravite).toBe("surveiller");
    expect(moyen.phrase).toMatch(/18 po au plus/);
    expect(verifierCuisine(cuisine([retombee(1450)])).constats.find((x) => x.id === "retombee:r")!.gravite).toBe("corriger");
  });

  it("profondeur comparée aux armoires du haut (13 po) ; hauteur absente : manquante", () => {
    const k = verifierCuisine(cuisine([retombee(2134, 400)])).constats.find((x) => x.id === "retombee:r")!;
    expect(k.details.join(" ")).toMatch(/dépasse de 2 3\/4 po/);
    expect(verifierCuisine(cuisine([retombee(null)])).manquantes.some((m) => m.id === "retombee:r")).toBe(true);
  });
});
