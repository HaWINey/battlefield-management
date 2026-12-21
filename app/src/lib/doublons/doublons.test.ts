import { describe, expect, it } from "vitest";
import { grouper, nomNormal, telNormal } from "./detection";
import { combler } from "./fusion";

const f = (id: string, nom: string, telephone: string | null = null, courriel: string | null = null) => ({ id, nom, telephone, courriel });

describe("doublons : détection", () => {
  it("normalisation : téléphone sur 10 chiffres, nom sans accents ni ponctuation", () => {
    expect(telNormal("+1 (418) 555-1234")).toBe("4185551234");
    expect(telNormal("555-1234")).toBeNull();
    expect(nomNormal("  Éric-Côté ")).toBe("eric cote");
  });
  it("groupe par téléphone, courriel ou nom, avec union transitive", () => {
    const g = grouper([f("a", "Lyne Essai", "418 555-1234"), f("b", "L. Fictif", "4185551234", "l@x.ca"), f("c", "Autre", null, "L@X.CA "), f("d", "Seul", "418 555-9999")]);
    expect(g).toHaveLength(1);
    expect(g[0].fiches.map((x) => x.id).sort()).toEqual(["a", "b", "c"]);
    expect(g[0].raison).toContain("même téléphone");
    expect(g[0].raison).toContain("même courriel");
  });
  it("même nom seulement", () => {
    expect(grouper([f("a", "Sophie Démo"), f("b", "sophie  demo")])[0].raison).toBe("même nom");
  });
});

describe("doublons : fusion des champs", () => {
  it("comble seulement les champs vides de la fiche gardée", () => {
    expect(combler({ email: null, phone: "1", city: "" }, { email: "a@b.ca", phone: "2", city: "Québec" }, ["email", "phone", "city"])).toEqual({ email: "a@b.ca", city: "Québec" });
  });
});
