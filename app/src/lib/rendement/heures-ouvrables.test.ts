import { describe, expect, it } from "vitest";
import { apresMinutesOuvrables, minutesOuvrables } from "./heures-ouvrables";

const D = (s: string) => new Date(s);

describe("minutes ouvrables (L4-08)", () => {
  it("dans la journée : temps réel", () => {
    expect(minutesOuvrables(D("2026-12-10T15:00:00Z"), D("2026-12-10T15:04:00Z"))).toBe(4); // 10 h → 10 h 04
  });

  it("lead à 19 h 58, appel le lendemain à 8 h 03 : 5 minutes ouvrables", () => {
    expect(minutesOuvrables(D("2026-12-11T00:58:00Z"), D("2026-12-11T13:03:00Z"))).toBe(5);
  });

  it("passage à l'heure d'été (8 mars 2026) : 19 h → 9 h le lendemain = 2 h ouvrables", () => {
    expect(minutesOuvrables(D("2026-03-08T00:00:00Z"), D("2026-03-08T13:00:00Z"))).toBe(120);
  });

  it("fin avant le début : 0", () => {
    expect(minutesOuvrables(D("2026-12-10T15:04:00Z"), D("2026-12-10T15:00:00Z"))).toBe(0);
  });

  it("plage réglable : jours de semaine seulement (vendredi soir → lundi 8 h 30)", () => {
    expect(minutesOuvrables(D("2026-12-12T00:00:00Z"), D("2026-12-14T13:30:00Z"), { ouverture: 8, fermeture: 20, jours: [1, 2, 3, 4, 5] })).toBe(90);
  });

  it("instant où 5 minutes ouvrables seront écoulées", () => {
    expect(apresMinutesOuvrables(D("2026-12-11T00:58:00Z"), 5).toISOString()).toBe("2026-12-11T13:03:00.000Z");
  });
});
