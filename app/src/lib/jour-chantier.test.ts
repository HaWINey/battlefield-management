import { describe, expect, it } from "vitest";
import { dernierJourDe, jourDe, jourLocal } from "./jour-chantier";

describe("jours de chantier (aucun décalage de fuseau)", () => {
  it("le 1er décembre enregistré à minuit UTC reste le 1er décembre, quel que soit le fuseau du navigateur", () => {
    const d = jourLocal("2026-12-01T00:00:00.000Z");
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours()]).toEqual([2026, 12, 1, 0]);
    expect(jourDe(d)).toBe("2026-12-01");
  });
  it("fin exclusive : une tâche du 1er au 3 se dessine jusqu'au 4 à minuit et revient au 3", () => {
    const debut = jourLocal("2026-12-01T00:00:00.000Z");
    const fin = jourLocal("2026-12-03T00:00:00.000Z", 1);
    expect(jourDe(fin)).toBe("2026-12-04");
    expect(dernierJourDe(fin, debut)).toBe("2026-12-03");
  });
  it("tâche d'un jour, fin de mois, et fin jamais avant le début", () => {
    const debut = jourLocal("2026-12-31T00:00:00.000Z");
    expect(jourDe(jourLocal("2026-12-31T00:00:00.000Z", 1))).toBe("2027-01-01");
    expect(dernierJourDe(jourLocal("2026-12-31T00:00:00.000Z", 1), debut)).toBe("2026-12-31");
    expect(dernierJourDe(debut, debut)).toBe("2026-12-31");
  });
});
