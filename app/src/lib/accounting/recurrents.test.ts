import { describe, expect, it } from "vitest";
import { avancerDate } from "./documents";
import { jourAncreDe } from "./recurrents";

const j = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
const jour = (d: Date) => d.toISOString().slice(0, 10);

describe("avancerDate (L2B-25 : fin de mois juste)", () => {
  it("31 janv. → 28 févr. → 31 mars (jour d'ancrage gardé)", () => {
    const fev = avancerDate(j("2026-01-31"), "MENSUEL", 31);
    expect(jour(fev)).toBe("2026-02-28");
    expect(jour(avancerDate(fev, "MENSUEL", 31))).toBe("2026-03-31");
  });
  it("année bissextile : 31 janv. 2028 → 29 févr.", () => {
    expect(jour(avancerDate(j("2028-01-31"), "MENSUEL", 31))).toBe("2028-02-29");
  });
  it("trimestriel et annuel passent l'année", () => {
    expect(jour(avancerDate(j("2026-11-30"), "TRIMESTRIEL", 30))).toBe("2027-02-28");
    expect(jour(avancerDate(j("2026-12-15"), "ANNUEL"))).toBe("2027-12-15");
    expect(jour(avancerDate(j("2026-08-31"), "SEMESTRIEL", 31))).toBe("2027-02-28");
  });
  it("sans ancrage : le jour de la date, rendu à midi UTC", () => {
    const d = avancerDate(new Date("2026-05-15T00:00:00.000Z"), "MENSUEL");
    expect(d.toISOString()).toBe("2026-06-15T12:00:00.000Z");
  });
});

describe("jourAncreDe", () => {
  it("jour de la première dépense générée, sinon de la prochaine date", () => {
    expect(jourAncreDe(j("2026-01-31"), j("2026-02-28"))).toBe(31);
    expect(jourAncreDe(null, j("2026-03-30"))).toBe(30);
  });
});
