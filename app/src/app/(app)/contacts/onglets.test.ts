import { describe, it, expect } from "vitest";
import { ongletDepuis } from "./onglets";

describe("onglet de la section Clients depuis ?tab=", () => {
  it("sans ?tab= → Clients acquis (le défaut)", () => {
    expect(ongletDepuis(null)).toBe("clients");
    expect(ongletDepuis(undefined)).toBe("clients");
    expect(ongletDepuis("")).toBe("clients");
  });
  it("les quatre clés", () => {
    expect(ongletDepuis("leads")).toBe("leads");
    expect(ongletDepuis("clients")).toBe("clients");
    expect(ongletDepuis("devis")).toBe("devis");
    expect(ongletDepuis("estimations")).toBe("estimations");
  });
  it("synonyme accepté : pipeline → leads", () => expect(ongletDepuis("pipeline")).toBe("leads"));
  it("inconnu → défaut, sans erreur", () => {
    expect(ongletDepuis("n-importe-quoi")).toBe("clients");
    expect(ongletDepuis("<script>")).toBe("clients");
  });
  it("tolère majuscules et espaces, et un paramètre répété", () => {
    expect(ongletDepuis(" Devis ")).toBe("devis");
    expect(ongletDepuis(["devis", "leads"])).toBe("devis");
  });
  it("L4-06 : l'ancien onglet Conversations n'existe plus (redirigé vers /messages par next.config.mjs)", () => {
    expect(ongletDepuis("conversations")).toBe("clients");
  });
});
