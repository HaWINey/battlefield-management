import { describe, expect, it } from "vitest";
import { choisirGarantie, type ContratGaranties } from "./garantie";

const c = (o: Partial<ContratGaranties>): ContratGaranties => ({ quoteId: "q", numero: "SOU-1", projectId: "p", projet: "Cour", signeLe: "2025-05-01", finDesTravaux: "2025-06-01", garanties: [], ...o });
const g = (travaux: string, etat: string, expiration: string | null, visitesMax = 2) => ({ travaux, dureeMois: 12, expiration, visitesMax, etat });

describe("après-vente : garantie d'une demande de service", () => {
  it("aucun contrat → à évaluer", () => {
    expect(choisirGarantie([]).verdict).toBe("A_EVALUER");
    expect(choisirGarantie([c({ garanties: [g("x", "AUCUNE", null)] })]).verdict).toBe("A_EVALUER");
  });
  it("ligne en vigueur → sous garantie, celle qui expire le plus tard", () => {
    const r = choisirGarantie([c({ garanties: [g("Pavé", "EN_VIGUEUR", "2026-06-01"), g("Muret", "EN_VIGUEUR", "2027-06-01", 3), g("Gazon", "EXPIREE", "2025-12-01")] })]);
    expect(r).toMatchObject({ verdict: "SOUS_GARANTIE", ligne: "Muret", expireLe: "2027-06-01", visitesMax: 3, quoteId: "q" });
    expect(r.explication).toContain("+1 autre ligne");
  });
  it("travaux pas terminés → à évaluer (déficience)", () => {
    expect(choisirGarantie([c({ finDesTravaux: null, garanties: [g("Pavé", "EN_ATTENTE_FIN_TRAVAUX", null)] })]).verdict).toBe("A_EVALUER");
  });
  it("tout expiré → hors garantie avec la dernière date", () => {
    expect(choisirGarantie([c({ garanties: [g("Pavé", "EXPIREE", "2025-06-01"), g("Muret", "EXPIREE", "2025-09-01")] })])).toMatchObject({ verdict: "HORS_GARANTIE", expireLe: "2025-09-01" });
  });
  it("le projet visé l'emporte, sinon le contrat avec une garantie en vigueur", () => {
    const vieux = c({ quoteId: "a", projectId: "pa", signeLe: "2024-01-01", garanties: [g("Pavé", "EN_VIGUEUR", "2026-12-31")] });
    const recent = c({ quoteId: "b", projectId: "pb", signeLe: "2025-08-01", garanties: [g("Cuisine", "EXPIREE", "2025-11-01")] });
    expect(choisirGarantie([recent, vieux]).quoteId).toBe("a");
    expect(choisirGarantie([recent, vieux], "pb")).toMatchObject({ quoteId: "b", verdict: "HORS_GARANTIE" });
  });
});
