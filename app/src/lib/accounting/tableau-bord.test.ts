import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/finances-privees/verrou", () => ({ exigerAccesBanque: vi.fn() }));
vi.mock("./reports", () => ({ etatResultats: vi.fn(), sommaireTaxes: vi.fn() }));

import { bornesTrimestre, etatTrimestre, trimestreDe } from "./tableau-bord";

describe("trimestres TPS/TVQ en jour de Québec (L2B-14)", () => {
  it("le 31 mars à 21 h (déjà avril en UTC) est encore au T1, en cours", () => {
    const soir = new Date("2026-04-01T01:00:00Z");
    expect(trimestreDe(soir)).toEqual({ annee: 2026, numero: 1 });
    expect(etatTrimestre(2026, 1, soir)).toBe("en_cours");
    expect(etatTrimestre(2026, 2, soir)).toBe("a_venir");
  });
  it("le 31 décembre à 23 h 30 est au T4 de l'année", () => {
    expect(trimestreDe(new Date("2027-01-01T04:30:00Z"))).toEqual({ annee: 2026, numero: 4 });
  });
  it("bornes en jours UTC (pièces à midi ou minuit UTC)", () => {
    const t = bornesTrimestre(2026, 1);
    expect(t.de.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(t.a.toISOString()).toBe("2026-03-31T23:59:59.999Z");
    expect(t.echeance.toISOString()).toBe("2026-04-30T23:59:59.999Z");
  });
});
