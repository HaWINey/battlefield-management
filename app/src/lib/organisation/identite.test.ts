import { describe, it, expect } from "vitest";
import { identiteDepuis, type ParametresEntreprise } from "./identite";

const base: ParametresEntreprise = {
  raisonSociale: "1111-2222 Québec inc.", nomCommercial: "Toitures Test", neq: null, numeroTps: null, numeroTvq: null,
  licenceRbq: "1111-2222-33", adresse: "1, rue Principale", ville: "Lévis", province: "QC", codePostal: "G6V 1A1",
  telephone: "418-555-0000", telephoneSoumissions: null, courriel: "a@b.ca", siteWeb: "https://toitures.test/",
  couleurPrimaire: null, signatureCommunications: null, representant: null, piedFacture: null,
  conditionsPaiementJours: 30, debutExercice: "01-01",
};

describe("identiteDepuis (T0.3)", () => {
  it("dérive les libellés sans aucune valeur de Exemple", () => {
    const i = identiteDepuis(base);
    expect(i.nomEtRaison).toBe("Toitures Test (1111-2222 Québec inc.)");
    expect(i.rbq).toBe("RBQ 1111-2222-33");
    expect(i.site).toBe("toitures.test");
    expect(i.telephoneSoumissions).toBe("418-555-0000");
    expect(i.signature).toBe("Toitures Test");
    expect(i.adresseComplete).toBe("1, rue Principale, Lévis (Québec), G6V 1A1");
    expect(JSON.stringify(i)).not.toMatch(/exemple construction|1234-5678/i);
  });
});
