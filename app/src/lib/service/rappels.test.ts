import { describe, expect, it } from "vitest";
import { joursEntre, lignesQuiExpirent } from "./rappels";

const contrat = (garanties: { travaux: string; expiration: string | null; etat: string }[]) => ({
  quoteId: "q", numero: "SOU-1", clientId: "c", client: "Anne", telephone: null, projectId: "p", projet: "Cour", statutProjet: null, adresse: null, signeLe: "2025-01-01", finDesTravaux: "2025-02-01",
  garanties: garanties.map((g) => ({ ...g, dureeMois: 12, debut: "2025-02-01", visitesMax: 2 })),
});

describe("après-vente : garanties qui expirent", () => {
  it("joursEntre", () => {
    expect(joursEntre("2026-12-02", "2027-01-01")).toBe(30);
    expect(joursEntre("2026-12-02", "2026-12-02")).toBe(0);
  });
  it("seulement les lignes en vigueur dans la fenêtre, triées par urgence", () => {
    const r = lignesQuiExpirent([contrat([
      { travaux: "Pavé", expiration: "2026-12-30", etat: "EN_VIGUEUR" },
      { travaux: "Muret", expiration: "2026-12-10", etat: "EN_VIGUEUR" },
      { travaux: "Loin", expiration: "2027-06-01", etat: "EN_VIGUEUR" },
      { travaux: "Expirée", expiration: "2026-11-01", etat: "EXPIREE" },
    ])] as never, "2026-12-02", 30);
    expect(r.map((x) => [x.ligne, x.joursRestants])).toEqual([["Muret", 8], ["Pavé", 28]]);
  });
});
