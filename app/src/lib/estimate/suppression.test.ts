import { describe, expect, it } from "vitest";
import { refusSuppressionEstimation } from "./suppression";

const q = (status: string, signedAt: Date | null = null) => ({ numero: "SOU-1", status, signedAt });

describe("suppression d'une estimation", () => {
  it("permise pour un brouillon sans soumission, ou dont la soumission est annulée ou refusée", () => {
    expect(refusSuppressionEstimation({ statut: "CALCULE", quote: null, nbDemandesPrix: 0 })).toBeNull();
    expect(refusSuppressionEstimation({ statut: "CALCULE", quote: q("EXPIRE"), nbDemandesPrix: 0 })).toBeNull();
    expect(refusSuppressionEstimation({ statut: "BROUILLON", quote: q("REFUSE"), nbDemandesPrix: 0 })).toBeNull();
  });
  it("refusée si verrouillée, envoyée, signée, ou si le brouillon de soumission existe encore", () => {
    expect(refusSuppressionEstimation({ statut: "VERROUILLE", quote: null, nbDemandesPrix: 0 })).toMatch(/verrouillée/);
    expect(refusSuppressionEstimation({ statut: "CALCULE", quote: q("ENVOYE"), nbDemandesPrix: 0 })).toMatch(/chez le client/);
    expect(refusSuppressionEstimation({ statut: "CALCULE", quote: q("ACCEPTE"), nbDemandesPrix: 0 })).toMatch(/signée/);
    expect(refusSuppressionEstimation({ statut: "CALCULE", quote: q("EXPIRE", new Date()), nbDemandesPrix: 0 })).toMatch(/signée/);
    expect(refusSuppressionEstimation({ statut: "CALCULE", quote: q("BROUILLON"), nbDemandesPrix: 0 })).toMatch(/annuler d'abord/);
  });
  it("refusée s'il y a des demandes de prix", () => {
    expect(refusSuppressionEstimation({ statut: "CALCULE", quote: null, nbDemandesPrix: 2 })).toMatch(/demande/);
  });
});
