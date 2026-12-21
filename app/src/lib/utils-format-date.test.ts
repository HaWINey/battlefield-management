import { describe, expect, it } from "vitest";
import { formatDate } from "./utils";

describe("formatDate (L2A-22, jour de Québec)", () => {
  it("un instant du soir à Québec reste la veille (le serveur tourne en UTC)", () => {
    expect(formatDate(new Date("2026-12-16T02:00:00Z"))).toBe(formatDate("2026-12-15T12:00:00Z"));
    expect(formatDate(new Date("2026-12-16T02:00:00Z"))).toMatch(/^15 /);
  });

  it("une date civile stockée à minuit UTC garde son jour", () => {
    expect(formatDate(new Date("2026-12-16T00:00:00.000Z"))).toMatch(/^16 /);
    expect(formatDate("2026-12-16")).toMatch(/^16 /);
  });

  it("l'option civile force la lecture voulue", () => {
    expect(formatDate(new Date("2026-12-16T02:00:00Z"), { civile: true })).toMatch(/^16 /);
    expect(formatDate(new Date("2026-12-16T00:00:00Z"), { civile: false })).toMatch(/^15 /);
  });

  it("valeur vide ou invalide : tiret", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("pas une date")).toBe("—");
  });
});
