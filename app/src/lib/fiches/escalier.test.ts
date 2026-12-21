import { describe, expect, it } from "vitest";
import { verifierEscalier } from "./escalier";
import { champsDuGenre, changerGenre, estObstacle, nouvelElement } from "./croquis-elements";
import { validerFiche, ficheSaisieSchema } from "./validation";
import { NON_MESUREE, type FicheSaisie } from "./types";

const c = (mm: number) => ({ mm, etat: "CONFIRMEE" as const });

describe("escalier relevé", () => {
  it("calcule la hauteur de marche et le giron d'une volée droite", () => {
    // 2 700 mm à monter en 14 contremarches, volée de 3 250 mm (13 girons).
    const v = verifierEscalier({ hauteurMm: 2700, courseMm: 3250, largeurMm: 900, echappeeMm: 2000, nbContremarches: 14 });
    expect(v.contremarcheMm).toBeCloseTo(192.9, 1);
    expect(v.gironMm).toBe(250);
    expect(v.alertes).toEqual([]);
    expect(v.conforme).toBe(true);
  });
  it("signale ce qui sort des repères", () => {
    const v = verifierEscalier({ hauteurMm: 2700, courseMm: 2000, largeurMm: 760, echappeeMm: 1800, nbContremarches: 12 });
    expect(v.alertes).toHaveLength(4); // marche trop haute, giron trop court, trop étroit, échappée trop basse
    expect(v.conforme).toBe(false);
  });
  it("ne conclut pas tant qu'il manque une mesure, et suggère un nombre de marches", () => {
    const v = verifierEscalier({ hauteurMm: 2700, courseMm: null, largeurMm: null, echappeeMm: null, nbContremarches: null });
    expect(v.conforme).toBe(false);
    expect(v.manque).toContain("nombre de contremarches");
    expect(v.nbSuggere).toBe(15);
    expect(v.contremarcheMm).toBeNull();
  });
  it("est un obstacle du croquis, avec ses mesures dans l'ordre", () => {
    expect(estObstacle("ESCALIER")).toBe(true);
    expect(champsDuGenre("ESCALIER")).toEqual(["largeur", "distance", "profondeur", "hauteur", "echappee"]);
    expect(champsDuGenre("PLATEFORME")).toEqual(["largeur", "distance", "profondeur", "hauteur"]);
    const e = { ...nouvelElement("e1", "ESCALIER", "m1"), nbMarches: 14, echappee: c(2000) };
    const col = changerGenre(e, "COLONNE");
    expect(col.nbMarches).toBeNull();
    expect(col.echappee).toBeUndefined();
  });
  it("la fiche accepte l'escalier et le plancher hors niveau, et avertit d'un escalier hors repères", () => {
    const fiche: FicheSaisie = {
      type: "SOUS_SOL", nom: "Sous-sol", hauteurPlafond: c(2300), plancherEcartMm: 19,
      murs: [
        { ref: "m1", direction: "E", longueur: c(4000) }, { ref: "m2", direction: "S", longueur: c(3000) },
        { ref: "m3", direction: "O", longueur: c(4000) }, { ref: "m4", direction: "N", longueur: c(3000) },
      ],
      elements: [{
        ref: "e1", type: "ESCALIER", murRef: "m1", position: c(0), largeur: c(2000), profondeur: c(900), hauteur: c(2700),
        hauteurSol: NON_MESUREE, nbMarches: 12, echappee: c(2000),
      }],
    };
    expect(ficheSaisieSchema.safeParse(fiche).success).toBe(true);
    const r = validerFiche(fiche);
    expect(r.erreurs).toEqual([]);
    expect(r.avertissements.some((a) => a.cible === "element:e1" && /hauteur de marche/.test(a.message))).toBe(true);
  });
});
