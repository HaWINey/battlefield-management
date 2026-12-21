import { describe, it, expect } from "vitest";
import { NOTES_MAXIMUM, NOTES_PAR_LOT, limiteNotes, lotSuivant } from "./notes";

describe("L10-07 — notes de la fiche lead par lots", () => {
  it("sans ?notes= ou valeur invalide → un lot", () => {
    for (const v of [undefined, null, "", "abc", "-5", "0", "NaN"]) expect(limiteNotes(v)).toBe(NOTES_PAR_LOT);
  });
  it("arrondit au lot supérieur et plafonne", () => {
    expect(limiteNotes("200")).toBe(200);
    expect(limiteNotes("150")).toBe(200);
    expect(limiteNotes("999999")).toBe(NOTES_MAXIMUM);
    expect(limiteNotes(["300", "100"])).toBe(300);
  });
  it("lot suivant : +100, rien au maximum", () => {
    expect(lotSuivant(100)).toBe(200);
    expect(lotSuivant(NOTES_MAXIMUM)).toBeNull();
  });
});
