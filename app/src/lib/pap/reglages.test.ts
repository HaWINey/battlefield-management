import { describe, expect, it } from "vitest";
import { AIDE_MEMOIRE_DEPART, aideMemoireDepart } from "./reglages";

// Audit 2e organisation (restes, vague 22) : l'aide-mémoire de départ nommait l'opératrice chez toute organisation.
describe("aide-mémoire de départ du porte-à-porte", () => {
  it("opératrice : le texte d'avant, inchangé", () => {
    expect(aideMemoireDepart(null)).toBe(AIDE_MEMOIRE_DEPART);
    expect(AIDE_MEMOIRE_DEPART).toContain("je suis avec Exemple Construction");
  });

  it("autre organisation : son nom, jamais celui de l'opératrice", () => {
    const t = aideMemoireDepart("Toitures Exemple");
    expect(t).not.toContain("Exemple Construction");
    expect(t).toContain("je suis avec Toitures Exemple");
    expect(t).toContain("Toitures Exemple garde votre nom");
  });
});
