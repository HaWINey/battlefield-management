import { describe, expect, it } from "vitest";
import { reparerAccentsCasses } from "./accents-casses";

/** Casse un texte comme l'opérateur l'a fait : UTF-8 relu en Latin-1. */
const casser = (s: string) => Buffer.from(s, "utf8").toString("latin1");

describe("reparerAccentsCasses", () => {
  it("répare un texte français cassé", () => {
    expect(reparerAccentsCasses("J'ai remarquÃ© que la soumission Ã©tait prÃªte")).toBe(
      "J'ai remarqué que la soumission était prête",
    );
    expect(reparerAccentsCasses(casser("Ça va très bien, à bientôt"))).toBe("Ça va très bien, à bientôt");
  });

  it("répare l'apostrophe courbe et le symbole de l'euro passés par Windows-1252", () => {
    expect(reparerAccentsCasses("lâ€™apprÃªt")).toBe("l’apprêt");
    expect(reparerAccentsCasses("5 â‚¬")).toBe("5 €");
  });

  it("laisse un texte normal intact", () => {
    for (const t of ["", "Bonjour", "J'ai remarqué que c'était prêt", "Rendez-vous à 14 h 😀", "São Paulo", "Ã"]) {
      expect(reparerAccentsCasses(t)).toBe(t);
    }
  });

  it("ne touche pas un texte qui mélange du cassé et des caractères hors Windows-1252", () => {
    const t = "remarquÃ© 😀";
    expect(reparerAccentsCasses(t)).toBe(t);
  });

  it("ne touche pas un texte dont la relecture en UTF-8 serait invalide", () => {
    const t = "Ã© et Ã seul à la fin Ã";
    expect(reparerAccentsCasses(t)).toBe(t);
  });
});
