import { describe, expect, it } from "vitest";
import { composerDescriptionLead, qualificationDepuisScan } from "./lead-scan-format";
import { normalize } from "./lead-scan-ai";

// Courriel type d'une plateforme de référencement (cas réel de novembre 2026).
const BRUT = {
  nom: "Marc-Olivier",
  telephone: "418-555-4376",
  telephone2: "",
  courriel: "client2@exemple.ca",
  adresse: "100 rue Exemple",
  ville: "Les Rivières",
  codePostal: "G1A 1A1",
  projet: "Rénovation de sous-sol",
  description: "Rénover le sous-sol partiellement aménagé (divisions, plomberie, rangement). Revoir l'isolation, installer du gypse et peindre.",
  budget: "3 000 $ - 5 000 $",
  echeancier: "Selon le calendrier de l'entrepreneur",
  typePropriete: "Bungalow (maison 1 étage)",
  statutClient: "Propriétaire (occupant)",
  disponibilite: "En tout temps",
  source: "soumission_renovation",
  plateforme: "SoumissionRénovation",
  referenceExterne: "1105277",
  coutLead: "32,05 $",
  autres: [{ label: "Note", valeur: "" }, { label: "Accès", valeur: "Entrée par le garage" }],
  confiance: 95,
};

describe("scan de lead — normalisation", () => {
  it("garde source, coût du lead et autres infos ; vide → null", () => {
    const d = normalize(BRUT);
    expect(d.source).toBe("SOUMISSION_RENOVATION");
    expect(d.coutLead).toBe(32.05);
    expect(d.telephone2).toBeNull();
    expect(d.autres).toEqual([{ label: "Accès", valeur: "Entrée par le garage" }]);
    expect(normalize({ source: "INVENTÉE", coutLead: null }).source).toBeNull();
    expect(normalize({ coutLead: null }).coutLead).toBeNull();
  });
});

describe("scan de lead — fiche", () => {
  const d = normalize(BRUT);

  it("description complète : travaux, budget, propriété, provenance", () => {
    const txt = composerDescriptionLead(d)!;
    expect(txt).toContain("Rénovation de sous-sol");
    expect(txt).toContain("installer du gypse");
    expect(txt).toContain("Budget du client : 3 000 $ - 5 000 $");
    expect(txt).toContain("Propriété : Bungalow (maison 1 étage) · Propriétaire (occupant)");
    expect(txt).toContain("Meilleur moment pour appeler : En tout temps");
    expect(txt).toContain("Accès : Entrée par le garage");
    expect(txt).toMatch(/Provenance : SoumissionRénovation · réf\. 1105277 · coût du lead 32,05\s\$/);
  });

  it("rien → null", () => {
    expect(composerDescriptionLead({})).toBeNull();
  });

  it("qualificationData avec les clés d'Jean, sans champs vides", () => {
    const q = qualificationDepuisScan(d);
    expect(q).toMatchObject({
      origine: "scan_ia",
      budget_approximatif: "3 000 $ - 5 000 $",
      echeancier: "Selon le calendrier de l'entrepreneur",
      type_propriete: "Bungalow (maison 1 étage)",
      reference_externe: "1105277",
      cout_lead: 32.05,
    });
    expect(q).not.toHaveProperty("telephone2");
  });
});
