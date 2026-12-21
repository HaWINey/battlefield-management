import { describe, it, expect } from "vitest";
import { sourceApresSaisie } from "./source-mesure";

describe("Origine des mesures après une saisie", () => {
  it("relevé : changer le matériau garde « surface estimée » ; changer la surface la retire", () => {
    const ref = JSON.stringify({ ficheId: "f", nom: "Cuisine", estimees: ["surface"] });
    const a = sourceApresSaisie("RELEVE", ref, { surface: 120, mat: "A" }, { surface: 120, mat: "B" });
    expect(a.sourceMesure).toBe("RELEVE");
    expect(JSON.parse(a.sourceRef!).estimees).toEqual(["surface"]);
    expect(JSON.parse(sourceApresSaisie("RELEVE", ref, { surface: 120 }, { surface: 130 }).sourceRef!).estimees).toEqual([]);
  });
  it("carte : un autre champ garde la mesure ; la surface retapée → saisie", () => {
    const ref = JSON.stringify({ source: "CARTE", params: ["surface"], formes: [] });
    expect(sourceApresSaisie("CARTE", ref, { surface: 400, coupes: "peu" }, { surface: 400, coupes: "moyen" }).sourceMesure).toBe("CARTE");
    expect(sourceApresSaisie("CARTE", ref, { surface: 400 }, { surface: 380 })).toEqual({ sourceMesure: "SAISIE", sourceRef: null });
  });
  it("IA → saisie dès qu'on touche la ligne", () => {
    expect(sourceApresSaisie("IA", "élevée — ...", { surface: 1 }, { surface: 1, x: 2 })).toEqual({ sourceMesure: "SAISIE", sourceRef: null });
  });
});
