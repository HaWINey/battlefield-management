import { describe, expect, it } from "vitest";
import { estTypeAppel, libelleHeures, momentsDepuisHeures, normaliserHeures } from "./rappels-delais";

describe("délais des rappels", () => {
  it("normalise", () => {
    expect(normaliserHeures("2, 24,24")).toEqual([24, 2]);
    expect(normaliserHeures([0.5, 1, "x", -3, 500])).toEqual([1, 0.5]);
    expect(normaliserHeures("")).toEqual([]);
    expect(normaliserHeures([72, 48, 24, 12, 4])).toHaveLength(4);
  });
  it("type appel", () => {
    expect(estTypeAppel("Appel")).toBe(true);
    expect(estTypeAppel("VISITE_SOUMISSION")).toBe(false);
  });
  it("moments à venir seulement", () => {
    const maintenant = new Date("2026-11-21T12:00:00Z");
    const rdv = new Date("2026-11-21T15:00:00Z");
    expect(momentsDepuisHeures(rdv, [24, 2, 0.5], maintenant).map((m) => m.heures)).toEqual([2, 0.5]);
    expect(libelleHeures(0.5)).toBe("30 min");
    expect(libelleHeures(24)).toBe("24 h");
  });
});
