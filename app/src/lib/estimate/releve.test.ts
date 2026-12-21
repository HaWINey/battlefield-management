import { describe, it, expect } from "vitest";
import { quantitesDepuisReleve, mesuresPourAssemblage, lireRefReleve, PARAMETRES_DEPUIS_RELEVE } from "./releve";
import type { ElementSaisie, FicheSaisie, Mesure } from "@/lib/fiches/types";
import { CUISINE } from "@/lib/fiches/exemples";

const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const E = (mm: number): Mesure => ({ mm, etat: "ESTIMEE" });
const N: Mesure = { mm: null, etat: "NON_MESUREE" };
const el = (o: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({ murRef: null, position: N, largeur: N, profondeur: N, hauteur: N, hauteurSol: N, ...o });
/** Pièce de 10 × 12 pi (3048 × 3658 mm), plafond 8 pi. */
const piece = (o: Partial<FicheSaisie> = {}): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: C(2438),
  murs: [{ ref: "m1", direction: "E", longueur: C(3658) }, { ref: "m2", direction: "S", longueur: C(3048) }, { ref: "m3", direction: "O", longueur: C(3658) }, { ref: "m4", direction: "N", longueur: C(3048) }],
  elements: [], ...o,
});

describe("Mesures depuis le relevé de pièces (R21)", () => {
  it("plancher, périmètre, plafond d'une pièce de 10 × 12 pi tout mesurée", () => {
    const r = quantitesDepuisReleve(piece()).quantites;
    expect(r.surfacePlancher).toMatchObject({ valeur: 120, etat: "MESUREE" });
    expect(r.surfacePlafond?.valeur).toBe(120);
    expect(r.perimetre).toMatchObject({ valeur: 44, etat: "MESUREE" });
    expect(r.surfaceMurs?.valeur).toBeCloseTo(352, 0); // 44 × 8
  });
  it("murs nets : porte et fenêtre mesurées retirées ; plinthes sans la porte", () => {
    const r = quantitesDepuisReleve(piece({ elements: [el({ ref: "p", type: "PORTE", largeur: C(914), hauteur: C(2032) }), el({ ref: "f", type: "FENETRE", largeur: C(914), hauteur: C(1219) })] })).quantites;
    expect(r.surfaceMurs?.valeur).toBeCloseTo(352 - 20 - 12, 0);
    expect(r.surfaceMurs?.etat).toBe("MESUREE");
    expect(r.plinthes?.valeur).toBeCloseTo(41, 0);
  });
  it("un mur estimé, une ouverture non mesurée ou un plafond inconnu → quantités « estimées »", () => {
    const m = piece(); m.murs[1] = { ...m.murs[1], longueur: E(3048) };
    expect(quantitesDepuisReleve(m).quantites.surfacePlancher?.etat).toBe("ESTIMEE");
    expect(quantitesDepuisReleve(piece({ elements: [el({ ref: "p", type: "PORTE" })] })).quantites.surfaceMurs?.etat).toBe("ESTIMEE");
    const sansPlafond = quantitesDepuisReleve(piece({ hauteurPlafond: N })).quantites.surfaceMurs!;
    expect(sansPlafond.etat).toBe("ESTIMEE");
    expect(sansPlafond.detail).toMatch(/plafond par défaut/);
  });
  it("mur nain + rampant : le mur compte pour sa hauteur, le rampant s'ajoute au plafond ; sans rampant → estimé", () => {
    const f = piece();
    f.murs[0] = { ...f.murs[0], genre: "NAIN", hauteur: C(1219), rampantMm: 1724 }; // montée 1219, pente ≈ 45°
    const r = quantitesDepuisReleve(f).quantites;
    expect(r.surfaceMurs?.valeur).toBeCloseTo(304, 0); // 12 pi × 4 pi + 32 pi × 8 pi
    expect(r.surfacePlafond).toMatchObject({ etat: "MESUREE", detail: "rampants compris" });
    expect(r.surfacePlafond?.valeur).toBeCloseTo(139.9, 1); // 120 + 12 pi × (rampant − avancée)
    f.murs[0] = { ...f.murs[0], rampantMm: null, hauteur: N };
    const s = quantitesDepuisReleve(f).quantites;
    expect(s.surfacePlafond).toMatchObject({ valeur: 120, etat: "ESTIMEE" });
    expect(s.surfaceMurs?.etat).toBe("ESTIMEE"); // hauteur du mur nain supposée
  });
  it("mur non mesuré → pas de surface, raison lisible", () => {
    const m = piece(); m.murs[2] = { ...m.murs[2], longueur: N };
    const r = quantitesDepuisReleve(m);
    expect(r.quantites.surfacePlancher).toBeUndefined();
    expect(r.manques.join()).toMatch(/non mesurée/);
  });
  it("armoires de la pièce = existantes : aucun caisson compté ; comptoir en pi² comme avant (profondeur par défaut → estimé)", () => {
    const r = quantitesDepuisReleve(piece({ elements: [
      el({ ref: "a1", type: "ARMOIRE_BASSE", largeur: C(914), profondeur: C(610) }), el({ ref: "a2", type: "ARMOIRE_BASSE", largeur: C(610), profondeur: C(610) }),
      el({ ref: "h1", type: "ARMOIRE_HAUTE", largeur: C(914) }), el({ ref: "i", type: "ILOT", largeur: C(1829) }),
    ] })).quantites;
    // aucune quantité « à installer » (la seule clé « armoire » est la démolition PROPOSÉE des existantes)
    expect(Object.keys(r).filter((k) => /armoire|vanite/i.test(k))).toEqual(["armoiresADemolir"]);
    expect(r.longueurComptoir?.valeur).toBeCloseTo(11, 0);
    expect(r.surfaceComptoir?.etat).toBe("ESTIMEE");
  });
  it("assemblage : seuls ses paramètres sont remplis ; les estimés sont listés ; sans correspondance → null", () => {
    const r = quantitesDepuisReleve(piece({ hauteurPlafond: N }));
    expect(mesuresPourAssemblage("CERAMIQUE_PLANCHER", r)).toEqual({ mesures: { surface: 120 }, estimees: [], manquants: [] });
    expect(mesuresPourAssemblage("PEINTURE_MURS", r)?.estimees).toEqual(["surface"]);
    expect(mesuresPourAssemblage("INSTALL_ARMOIRES", r)).toBeNull(); // jamais tiré d'un relevé (armoires existantes)
    expect(mesuresPourAssemblage("INSTALL_VANITE", r)).toBeNull();
    expect(mesuresPourAssemblage("PATIO_PAVE", r)).toBeNull();
  });
  it("bloc d'armoires existantes + vanité : zéro caisson et zéro vanité à installer ; surface de comptoir identique à avant", () => {
    const bloc = el({ ref: "b", type: "ARMOIRE_BASSE", nom: "Armoires du bas existantes — bloc continu", largeur: C(2438), profondeur: C(610) });
    const r = quantitesDepuisReleve(piece({ elements: [bloc, el({ ref: "h", type: "ARMOIRE_HAUTE", largeur: C(2438) }), el({ ref: "v", type: "VANITE", largeur: C(914) })] }));
    expect(r.quantites).not.toHaveProperty("nbArmoires");
    expect(r.quantites).not.toHaveProperty("nbVanites");
    expect(mesuresPourAssemblage("INSTALL_ARMOIRES", r)).toBeNull();
    expect(mesuresPourAssemblage("INSTALL_VANITE", r)).toBeNull();
    // Avant le correctif : 2438 × 610 mm = 16,0 pi² et 8,0 pi lin. — inchangé.
    expect(r.quantites.surfaceComptoir).toEqual({ valeur: 16, unite: "pi²", etat: "MESUREE" });
    expect(r.quantites.longueurComptoir).toEqual({ valeur: 8, unite: "pi lin.", etat: "MESUREE" });
    // Renommer l'armoire n'y change rien : c'est la fiche de PIÈCE qui la rend existante, pas son nom.
    expect(quantitesDepuisReleve(piece({ elements: [{ ...bloc, nom: "Armoires neuves" }] })).quantites).not.toHaveProperty("nbArmoires");
  });
  it("armoires existantes à démolir : pi lin. de toutes les armoires, vanités et de l'îlot, détail par groupe ; PROPOSÉ (aucun assemblage)", () => {
    const r = quantitesDepuisReleve(piece({ elements: [
      el({ ref: "a1", type: "ARMOIRE_BASSE", largeur: C(2438) }), el({ ref: "h1", type: "ARMOIRE_HAUTE", largeur: C(1829) }),
      el({ ref: "g", type: "GARDE_MANGER", largeur: C(610) }), el({ ref: "i", type: "ILOT", largeur: C(1829) }),
      el({ ref: "p", type: "PORTE", largeur: C(810) }),
    ] }));
    expect(r.quantites.armoiresADemolir).toEqual({ valeur: 22, unite: "pi lin.", etat: "MESUREE", detail: "bas 8 pi, haut 6 pi, pleine hauteur 2 pi, îlot 6 pi" });
    // jamais reliée à un assemblage : elle ne remplit aucune ligne toute seule
    expect(Object.values(PARAMETRES_DEPUIS_RELEVE).some((carte) => Object.values(carte).includes("armoiresADemolir"))).toBe(false);
  });
  it("armoires à démolir : largeur non mesurée (bloc continu) → valeur par défaut et quantité ESTIMÉE ; aucune armoire → absente", () => {
    const r = quantitesDepuisReleve(piece({ elements: [el({ ref: "b", type: "ARMOIRE_BASSE", nom: "Armoires du bas existantes — bloc continu", largeur: N })] }));
    expect(r.quantites.armoiresADemolir).toMatchObject({ valeur: 2, etat: "ESTIMEE", detail: "bas 2 pi" });
    expect(quantitesDepuisReleve(piece()).quantites).not.toHaveProperty("armoiresADemolir");
  });
  it("l'exemple de cuisine du module fiches se calcule sans erreur", () => {
    expect(() => quantitesDepuisReleve(CUISINE)).not.toThrow();
  });
  it("référence de ligne : lue seulement pour une source RELEVE", () => {
    expect(lireRefReleve("RELEVE", JSON.stringify({ ficheId: "f1", nom: "Cuisine", estimees: ["surface"] }))).toEqual({ ficheId: "f1", nom: "Cuisine", estimees: ["surface"] });
    expect(lireRefReleve("SAISIE", "{}")).toBeNull();
    expect(lireRefReleve("RELEVE", "pas du json")).toBeNull();
  });
});
