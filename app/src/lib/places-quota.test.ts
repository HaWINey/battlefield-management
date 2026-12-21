import { describe, expect, it } from "vitest";
import { debutMoisQuebec } from "./places-quota";

describe("debutMoisQuebec", () => {
  it("1er du mois à minuit, heure de l'Est", () => {
    // 30 octobre 2026, 22 h UTC → 1er octobre 00 h HAE = 04 h UTC
    expect(debutMoisQuebec(new Date("2026-10-30T22:00:00Z")).toISOString()).toBe("2026-10-01T04:00:00.000Z");
    // 1er novembre 2026, 03 h UTC = 31 octobre 23 h HAE → encore octobre
    expect(debutMoisQuebec(new Date("2026-11-01T03:00:00Z")).toISOString()).toBe("2026-10-01T04:00:00.000Z");
    // 15 décembre 2026 (HNE) → 1er décembre 00 h = 05 h UTC
    expect(debutMoisQuebec(new Date("2026-12-15T12:00:00Z")).toISOString()).toBe("2026-12-01T05:00:00.000Z");
    // Changement d'heure dans le mois (8 nov.) : 20 novembre → 1er novembre 00 h HAE = 04 h UTC
    expect(debutMoisQuebec(new Date("2026-11-20T12:00:00Z")).toISOString()).toBe("2026-11-01T04:00:00.000Z");
  });
});
