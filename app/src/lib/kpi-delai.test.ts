import { describe, expect, it } from "vitest";
import { mediane, msOuvrables } from "./kpi";

const MIN = 60_000;

describe("délai de premier contact (L2A-42)", () => {
  it("lead arrivé à 22 h, contacté à 8 h 10 le lendemain → 10 min", () => {
    // 22 h HNE = 3 h UTC le lendemain ; 8 h 10 HNE = 13 h 10 UTC.
    expect(msOuvrables(new Date("2026-11-19T03:00:00Z"), new Date("2026-11-19T13:10:00Z"))).toBe(10 * MIN);
  });
  it("dans la journée : le temps réel", () => {
    expect(msOuvrables(new Date("2026-11-18T15:00:00Z"), new Date("2026-11-18T15:25:00Z"))).toBe(25 * MIN);
  });
  it("à cheval sur 20 h : seule la partie avant 20 h compte, et la reprise à 8 h", () => {
    // 19 h 50 → 8 h 05 le lendemain (HNE) = 10 + 5 min.
    expect(msOuvrables(new Date("2026-11-19T00:50:00Z"), new Date("2026-11-19T13:05:00Z"))).toBe(15 * MIN);
  });
  it("heure avancée (HAE) : 8 h = 12 h UTC", () => {
    expect(msOuvrables(new Date("2026-07-10T02:00:00Z"), new Date("2026-07-10T12:30:00Z"))).toBe(30 * MIN);
  });
  it("fin avant le début → 0", () => {
    expect(msOuvrables(new Date("2026-11-18T15:00:00Z"), new Date("2026-11-18T14:00:00Z"))).toBe(0);
  });
  it("médiane, pas moyenne : un lead oublié ne fausse pas le chiffre", () => {
    expect(mediane([5, 7, 600])).toBe(7);
    expect(mediane([4, 10])).toBe(7);
    expect(mediane([])).toBeNull();
  });
});
