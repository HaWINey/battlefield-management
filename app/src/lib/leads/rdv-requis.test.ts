import { describe, expect, it } from "vitest";
import { dateFicheAVenir, dateRdvValide, lireDateHeureQuebec } from "./rdv-requis";

const maintenant = new Date("2026-11-25T15:00:00Z");

describe("RDV requis pour « RDV booké »", () => {
  it("refuse une date absente ou illisible", () => {
    expect(dateRdvValide(null, maintenant)).toBe(false);
    expect(dateRdvValide("", maintenant)).toBe(false);
    expect(dateRdvValide("pas une date", maintenant)).toBe(false);
  });
  it("refuse une date passée depuis plus de 12 h", () => {
    expect(dateRdvValide("2026-11-24T23:30:00Z", maintenant)).toBe(false);
  });
  it("accepte une date à venir ou de la journée", () => {
    expect(dateRdvValide("2026-11-26T23:30:00Z", maintenant)).toBe(true);
    expect(dateRdvValide("2026-11-25T10:00:00Z", maintenant)).toBe(true);
  });
  it("date de fiche : seulement si à venir", () => {
    expect(dateFicheAVenir(null, maintenant)).toBe(false);
    expect(dateFicheAVenir(new Date("2026-11-24T23:30:00Z"), maintenant)).toBe(false);
    expect(dateFicheAVenir(new Date("2026-11-27T14:00:00Z"), maintenant)).toBe(true);
  });
});

describe("lireDateHeureQuebec", () => {
  it("heure sans fuseau = heure de Québec (normale et avancée)", () => {
    expect(lireDateHeureQuebec("2026-11-24T18:30")).toBe("2026-11-24T23:30:00.000Z");
    expect(lireDateHeureQuebec("2026-07-10T14:00")).toBe("2026-07-10T18:00:00.000Z");
  });
  it("date avec fuseau inchangée", () => {
    expect(lireDateHeureQuebec("2026-11-24T23:30:00.000Z")).toBe("2026-11-24T23:30:00.000Z");
    expect(lireDateHeureQuebec("2026-11-24T18:30-05:00")).toBe("2026-11-24T18:30-05:00");
  });
});
