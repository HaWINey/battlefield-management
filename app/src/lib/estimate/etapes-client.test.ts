import { describe, expect, it } from "vitest";
import { etapesOption, etapesPersoValides, fusionnerEtapes } from "./etapes-client";

describe("étapes « Travaux inclus »", () => {
  it("option à 2 recettes : étapes fusionnées sans doublon (casse, accents, point final), ordre des lignes", () => {
    const pave = ["Nettoyage à pression", "Retrait du sable", "Sable polymère", "Nettoyage"];
    const correction = ["Démontage des pavés", "Correction de la fondation", "Sable polymère.", "NETTOYAGE"];
    expect(fusionnerEtapes([pave, correction])).toEqual(["Nettoyage à pression", "Retrait du sable", "Sable polymère", "Nettoyage", "Démontage des pavés", "Correction de la fondation"]);
    expect(fusionnerEtapes([["Élévation"], ["elevation"]])).toEqual(["Élévation"]);
  });
  it("étapes perso prioritaires sur celles des recettes", () => {
    expect(etapesOption(["1. A", "2. B"], ["X", "Y"])).toEqual(["1. A", "2. B"]);
    expect(etapesOption(null, ["X", "x", "Y"])).toEqual(["X", "Y"]);
    expect(etapesOption([], ["X"])).toEqual(["X"]);
  });
  it("perso : nettoyées, vides retirées, liste vide = automatique", () => {
    expect(etapesPersoValides(["  a ", "", 3, "b"])).toEqual(["a", "b"]);
    expect(etapesPersoValides(["", " "])).toBeNull();
    expect(etapesPersoValides("a")).toBeNull();
  });
});
