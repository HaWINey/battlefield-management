import { describe, expect, it } from "vitest";
import { bornesJoursQuebec, weekKey } from "./timeclock";

describe("semaine de paie en heure de Québec (L2B-15)", () => {
  it("un quart du dimanche soir (20 h 30, déjà lundi en UTC) compte dans la semaine du dimanche", () => {
    const dimancheSoir = new Date("2026-11-30T01:30:00Z"); // dim. 29 nov. 2026, 20 h 30 HNE
    expect(weekKey(dimancheSoir)).toBe("2026-W48");
    expect(weekKey(dimancheSoir)).toBe(weekKey("2026-11-29"));
    expect(weekKey(dimancheSoir)).not.toBe(weekKey("2026-11-30"));
  });
  it("même chose l'été (HAE)", () => {
    expect(weekKey(new Date("2026-07-27T01:00:00Z"))).toBe("2026-W30"); // dim. 26 juil., 21 h
  });
  it("dimanche soir du passage à l'heure avancée", () => {
    expect(weekKey(new Date("2026-03-09T03:30:00Z"))).toBe("2026-W10"); // dim. 8 mars, 23 h 30 HAE
  });
  it("un jour AAAA-MM-JJ est pris tel quel", () => {
    expect(weekKey("2026-11-30")).toBe("2026-W49");
  });
});

describe("export de paie « du 1er au 15 » (jours de Québec)", () => {
  const { de, a } = bornesJoursQuebec("2026-12-01", "2026-12-15");
  const dedans = (d: Date) => d >= de! && d < a!;
  it("un quart le 15 à 21 h est inclus", () => {
    expect(dedans(new Date("2026-12-16T02:00:00Z"))).toBe(true);
  });
  it("un quart le 30 (du mois d'avant) à 21 h est exclu", () => {
    expect(dedans(new Date("2026-12-01T02:00:00Z"))).toBe(false);
  });
  it("le 1er à 0 h 30 est inclus, le 16 à 0 h 30 exclu", () => {
    expect(dedans(new Date("2026-12-01T05:30:00Z"))).toBe(true);
    expect(dedans(new Date("2026-12-16T05:30:00Z"))).toBe(false);
  });
  it("jour absent ou invalide → borne ouverte", () => {
    expect(bornesJoursQuebec(null, "nimporte")).toEqual({ de: undefined, a: undefined });
  });
});
