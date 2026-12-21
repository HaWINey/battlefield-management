import { describe, expect, it } from "vitest";
import { IDENTITE_FICTIVE, IDENTITE_OPERATRICE } from "./identites.test.data";
import { TERRITOIRE_OPERATRICE, sousTitreTerritoire, territoireDe } from "./identite";
import { gainsSousTraitant } from "@/lib/sous-traitants/gabarits-prix";

// Audit 2e organisation (restes, vague 22) : la page « Vos tarifs » et les pages des fournisseurs disaient « Québec et
// Lévis » à toute organisation.
describe("territoire affiché sur les pages publiques", () => {
  it("opératrice : Québec et Lévis, comme avant", () => {
    expect(territoireDe(IDENTITE_OPERATRICE)).toBe("Québec et Lévis");
    expect(sousTitreTerritoire("Sous-traitance", territoireDe(IDENTITE_OPERATRICE))).toBe("Sous-traitance · Québec et Lévis");
    expect(sousTitreTerritoire("Fournisseurs", territoireDe(IDENTITE_OPERATRICE))).toBe("Fournisseurs · Québec et Lévis");
  });

  it("autre organisation : sa ville, sinon aucune mention", () => {
    expect(territoireDe({ ...IDENTITE_FICTIVE, ville: "Sherbrooke" })).toBe("Sherbrooke");
    expect(territoireDe({ ...IDENTITE_FICTIVE, ville: null })).toBeNull();
    expect(sousTitreTerritoire("Sous-traitance", null)).toBe("Sous-traitance");
  });

  it("gains du sous-traitant : textes de l'opératrice inchangés par défaut", () => {
    const g = gainsSousTraitant("Plombier", "Exemple");
    expect(g).toEqual(gainsSousTraitant("Plombier", "Exemple", TERRITOIRE_OPERATRICE));
    expect(g[0]).toBe("✓ Du travail récurrent en sous-traitance : des chantiers de cuisine et de salle de bain toute l'année à Québec et Lévis, sans que vous ayez à chercher les clients ni à faire de soumission.");
    expect(g[3]).toContain("ses partenaires de la région de Québec (designers");
    expect(gainsSousTraitant("Fournisseur d'armoires", "Exemple")[0]).toContain("toute l'année à Québec et Lévis, et nous commandons");
  });

  it("gains du sous-traitant d'une autre organisation : jamais Québec ni Lévis", () => {
    const sans = gainsSousTraitant("Plombier", IDENTITE_FICTIVE.signature, null).join(" ");
    expect(sans).not.toMatch(/Québec|Lévis/);
    const ville = gainsSousTraitant("Plombier", IDENTITE_FICTIVE.signature, "Sherbrooke").join(" ");
    expect(ville).toContain("toute l'année à Sherbrooke");
    expect(ville).toContain("partenaires de la région de Sherbrooke");
    expect(ville).not.toMatch(/Québec|Lévis/);
  });
});
