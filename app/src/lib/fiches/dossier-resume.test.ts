import { describe, it, expect } from "vitest";
import { CUISINE } from "./exemples";
import { resumePiece } from "./dossier-resume";
import { NON_MESUREE } from "./types";

describe("dossier — résumé des mesures d'une pièce", () => {
  it("dit ce qui est confirmé, estimé, non mesuré ; plafond non mesuré dit tel quel", () => {
    const r = resumePiece(CUISINE, "cm");
    expect(r.murs.total).toBe(CUISINE.murs.length);
    expect(r.murs.confirmes + r.murs.estimes + r.murs.nonMesures).toBe(r.murs.total);
    expect(r.plafond).toBe("non mesurée");
    expect(r.planPossible).toBe(true);
    expect(r.lignesMurs[0]).toMatch(/^Mur 1 .*\((vers l'est|vers le sud|vers l'ouest|vers le nord)\) : /);
  });

  it("tous les murs mesurés et confirmés → dimensions hors tout sans « ~ »", () => {
    const f = { ...CUISINE, murs: [
      { ref: "a", direction: "E" as const, longueur: { mm: 3210, etat: "CONFIRMEE" as const }, nom: null, note: null },
      { ref: "b", direction: "S" as const, longueur: { mm: 3970, etat: "CONFIRMEE" as const }, nom: null, note: null },
      { ref: "c", direction: "O" as const, longueur: { mm: 3210, etat: "CONFIRMEE" as const }, nom: null, note: null },
      { ref: "d", direction: "N" as const, longueur: { mm: 3970, etat: "CONFIRMEE" as const }, nom: null, note: null },
    ], elements: [] };
    expect(resumePiece(f, "cm").dimensions).toBe("321 cm × 397 cm (hors tout)");
    expect(resumePiece({ ...f, murs: f.murs.map((m, i) => (i === 0 ? { ...m, longueur: { mm: 3210, etat: "ESTIMEE" as const } } : m)) }, "cm").dimensions)
      .toBe("~321 cm × 397 cm (hors tout) — en partie estimées");
  });

  it("AUCUN mur mesuré → pas de plan (jamais un plan tout en « ? »), et c'est dit", () => {
    const r = resumePiece({ ...CUISINE, murs: CUISINE.murs.map((m) => ({ ...m, longueur: NON_MESUREE })) }, "cm");
    expect(r.planPossible).toBe(false);
    expect(r.dimensions).toMatch(/Mesures non relevées/);
  });

  it("aucun symbole hors de la police Helvetica du PDF", () => {
    const r = resumePiece(CUISINE, "po");
    const tout = [r.titre, r.dimensions, r.plafond, ...r.lignesMurs].join(" ");
    expect(tout).not.toMatch(/[→←↑↓≈◇≠]/);
  });
});
