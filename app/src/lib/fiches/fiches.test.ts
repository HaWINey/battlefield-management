import { describe, it, expect } from "vitest";
import type { ElementSaisie, FicheSaisie, Mesure, MurSaisie } from "./types";
import { NON_MESUREE } from "./types";
import { CUISINE, SALLE_DE_BAIN } from "./exemples";

const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const NM = NON_MESUREE;
const mur = (ref: string, direction: MurSaisie["direction"], longueur: Mesure): MurSaisie => ({ ref, direction, longueur, nom: null, note: null });
const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  nom: null, murRef: null, position: NM, coin: null, relation: null, referenceRef: null,
  largeur: NM, profondeur: NM, hauteur: NM, hauteurSol: NM, note: null, ...p,
});
import { validerFiche, cyclesDePlacement, ficheSaisieSchema } from "./validation";
import { calculerPlan } from "./geometrie";
import { saisieEnMm, mmEnTexte } from "./unites";

describe("fiches de mesures — test d'acceptation", () => {
  it("la cuisine passe la forme (Zod) et la validation, sans erreur", () => {
    expect(ficheSaisieSchema.safeParse(CUISINE).success).toBe(true);
    const v = validerFiche(CUISINE);
    expect(v.erreurs).toEqual([]);
    // Les deux portes de l'alcôve sont signalées « non placées », pas inventées.
    expect(v.avertissements.filter((a) => a.message.includes("non placé"))).toHaveLength(2);
  });

  it("la cuisine se referme exactement et se dessine avec ses vraies mesures", () => {
    const plan = calculerPlan(CUISINE);
    expect(plan.ecart).toEqual([0, 0]);
    expect(plan.bornes).toMatchObject({ minX: 0, minY: 0, maxX: 3210, maxY: 3970 });
    expect(plan.murs.map((m) => m.etat)).toEqual(["CONFIRMEE", "CONFIRMEE", "CONFIRMEE", "ESTIMEE", "CONFIRMEE", "CONFIRMEE"]);
    // Le mur de la fenêtre va du coin sud-ouest (0,3970) vers le nord : la fenêtre est à 1860–2990 mm du début,
    // donc 98 cm la séparent du fond (3970 − 2990 = 980 = profondeur de l'alcôve).
    const fen = plan.elements.find((e) => e.ref === "e1")!;
    expect(fen.positionMm).toBe(1860);
    expect(fen.coins[0]).toEqual([0, 3970 - 1860]);
    expect(fen.coins[1]).toEqual([0, 3970 - 2990]);
    // Évier centré sous la fenêtre, LV puis cuisinière vers le début du mur (à gauche face au mur).
    const pos = (r: string) => plan.elements.find((e) => e.ref === r)!;
    expect(pos("e2").positionMm + pos("e2").largeurMm / 2).toBe(1860 + 1130 / 2);
    expect(pos("e3").positionMm + pos("e3").largeurMm).toBe(pos("e2").positionMm);
    expect(pos("e4").positionMm + pos("e4").largeurMm).toBe(pos("e3").positionMm);
    expect(pos("e5").positionMm + pos("e5").largeurMm / 2).toBe(pos("e4").positionMm + pos("e4").largeurMm / 2);
    // Radiateur au début du mur, sa largeur reste « estimée ».
    expect(pos("e6").positionMm).toBe(0);
    expect(pos("e6").etatLargeur).toBe("ESTIMEE");
    // Tout tient sur le mur de la fenêtre sans chevauchement : radiateur < cuisinière.
    expect(pos("e6").positionMm + pos("e6").largeurMm).toBeLessThanOrEqual(pos("e4").positionMm);
    // Garde-manger dans le coin fond-droite : fin du mur du fond, x = 3210 − 970.
    expect(pos("e7").coins[0]).toEqual([3210 - 970, 980]);
    expect(pos("e7").coins[1]).toEqual([3210, 980]);
    // Ouverture : 222 cm de mur depuis le coin sud-est, puis 99 cm d'ouverture jusqu'au coin sud-ouest.
    expect(pos("e8").positionMm).toBe(2220);
    expect(pos("e8").coins[0]).toEqual([3210 - 2220, 3970]);
    expect(pos("e8").coins[1]).toEqual([0, 3970]);
    // Les deux portes de l'alcôve : listées à côté du plan.
    expect(plan.nonPlaces.map((e) => e.ref)).toEqual(["e9", "e10"]);
  });

  it("la salle de bain sans aucune mesure est valide et se dessine en schéma", () => {
    expect(ficheSaisieSchema.safeParse(SALLE_DE_BAIN).success).toBe(true);
    const v = validerFiche(SALLE_DE_BAIN);
    expect(v.erreurs).toEqual([]);
    expect(v.avertissements.some((a) => a.message.includes("4 murs non mesurés"))).toBe(true);
    const plan = calculerPlan(SALLE_DE_BAIN);
    expect(plan.ecart).toEqual([0, 0]); // contour schématique refermé
    expect(plan.murs.every((m) => m.etat === "SCHEMATIQUE")).toBe(true);
    // Le mur du fond est au moins aussi long que le bain de 60 po (1524 mm).
    expect(plan.murs[0].longueurMm).toBeGreaterThanOrEqual(1524);
    expect(plan.elements.find((e) => e.ref === "e2")!.largeurMm).toBe(1524);
  });
});

describe("fiches de mesures — refus à la saisie", () => {
  it("refuse un placement circulaire (A à gauche de B, B à gauche de A)", () => {
    const f: FicheSaisie = {
      ...CUISINE,
      elements: [
        el({ ref: "a", type: "LAVE_VAISSELLE", murRef: "m6", relation: "A_GAUCHE_DE", referenceRef: "b" }),
        el({ ref: "b", type: "CUISINIERE", murRef: "m6", relation: "A_GAUCHE_DE", referenceRef: "a" }),
      ],
    };
    expect(cyclesDePlacement(f)).toEqual([["a", "b"]]);
    const v = validerFiche(f);
    expect(v.erreurs.some((e) => e.message.startsWith("Placement circulaire"))).toBe(true);
    // Le dessin ne boucle pas pour autant.
    expect(() => calculerPlan(f)).not.toThrow();
  });

  it("refuse un cycle plus long (a → b → c → a) et l'auto-référence", () => {
    const f: FicheSaisie = {
      ...CUISINE,
      elements: [
        el({ ref: "a", type: "EVIER", murRef: "m6", relation: "A_DROITE_DE", referenceRef: "b" }),
        el({ ref: "b", type: "LAVE_VAISSELLE", murRef: "m6", relation: "A_DROITE_DE", referenceRef: "c" }),
        el({ ref: "c", type: "CUISINIERE", murRef: "m6", relation: "A_DROITE_DE", referenceRef: "a" }),
        el({ ref: "d", type: "HOTTE", murRef: "m6", relation: "CENTRE_SUR", referenceRef: "d" }),
      ],
    };
    const v = validerFiche(f);
    expect(v.erreurs.filter((e) => e.message.startsWith("Placement circulaire"))).toHaveLength(2);
    expect(v.erreurs.some((e) => e.message.includes("par rapport à lui-même"))).toBe(true);
  });

  it("refuse un contour qui ne se referme pas (au-delà de 20 mm)", () => {
    const f: FicheSaisie = { ...CUISINE, murs: CUISINE.murs.map((m) => (m.ref === "m5" ? { ...m, longueur: C(3100) } : m)) };
    expect(validerFiche(f).erreurs.some((e) => e.message.includes("ne se referme pas"))).toBe(true);
  });

  it("refuse deux murs consécutifs sans angle droit, et un nombre impair de murs", () => {
    const f: FicheSaisie = { ...SALLE_DE_BAIN, murs: [mur("a", "E", NM), mur("b", "O", NM), mur("c", "S", NM), mur("d", "N", NM), mur("e", "E", NM)] };
    const v = validerFiche(f);
    expect(v.erreurs.some((e) => e.message.includes("tourner à 90°"))).toBe(true);
    expect(v.erreurs.some((e) => e.message.includes("nombre PAIR"))).toBe(true);
  });

  it("refuse un élément qui dépasse son mur et une valeur sans état cohérent", () => {
    const f: FicheSaisie = {
      ...CUISINE,
      elements: [
        el({ ref: "x", type: "FENETRE", murRef: "m2", position: C(500), largeur: C(600) }), // 1100 > 980
        el({ ref: "y", type: "PORTE", murRef: "m1", position: { mm: 100, etat: "NON_MESUREE" } }),
      ],
    };
    const v = validerFiche(f);
    expect(v.erreurs.some((e) => e.message.includes("dépasse le mur"))).toBe(true);
    expect(v.erreurs.some((e) => e.message.includes("état est « non mesurée »"))).toBe(true);
  });
});

describe("fiches de mesures — unités (stockage en mm entiers)", () => {
  it("convertit la saisie en mm entiers", () => {
    expect(saisieEnMm("60", "po")).toBe(1524);
    expect(saisieEnMm("38 1/2", "po")).toBe(978);
    expect(saisieEnMm("97,5", "cm")).toBe(975);
    expect(saisieEnMm("321", "cm")).toBe(3210);
    expect(saisieEnMm("abc", "cm")).toBeNull();
  });
  it("affiche en cm ou en po", () => {
    expect(mmEnTexte(3210, "cm")).toBe("321 cm");
    expect(mmEnTexte(975, "cm")).toBe("97,5 cm");
    expect(mmEnTexte(1524, "po")).toBe("60 po");
    expect(mmEnTexte(978, "po")).toBe("38 1/2 po");
  });
});
