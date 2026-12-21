import { describe, expect, it } from "vitest";
import { jourEcheance } from "./jour-echeance";

describe("jour d'une échéance", () => {
  it("date seule (minuit UTC) : le jour saisi, pas la veille", () => {
    expect(jourEcheance(new Date("2026-12-01"))).toBe("2026-12-01");
  });
  it("avec une heure : le jour de Québec", () => {
    expect(jourEcheance(new Date("2026-12-02T02:30:00Z"))).toBe("2026-12-01");
    expect(jourEcheance(new Date("2026-12-01T15:00:00Z"))).toBe("2026-12-01");
  });
});
