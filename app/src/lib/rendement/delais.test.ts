import { describe, expect, it } from "vitest";
import { delaiVisiteSoumissionJours, finDeVisite, joursDepuisVisite, mediane, moyenne, visiteEnRetard } from "./delais";

const D = (s: string) => new Date(s);

describe("fin de visite (L4-09)", () => {
  it("rendez-vous annulé ou client absent : ignoré ; date du lead à défaut", () => {
    const rdvAt = D("2026-12-01T15:00:00Z");
    expect(finDeVisite([{ dateHeure: D("2026-12-03T15:00:00Z"), dureeMin: 60, statut: "NO_SHOW" }, { dateHeure: D("2026-12-04T15:00:00Z"), dureeMin: 60, statut: "ANNULE" }], rdvAt, D("2026-12-10T00:00:00Z"))).toEqual(rdvAt);
  });

  it("plusieurs rendez-vous : le dernier avant l'envoi, durée comprise", () => {
    const rdvs = [
      { dateHeure: D("2026-12-01T15:00:00Z"), dureeMin: 30, statut: "COMPLETE" },
      { dateHeure: D("2026-12-05T15:00:00Z"), dureeMin: 60, statut: "COMPLETE" },
      { dateHeure: D("2026-12-20T15:00:00Z"), dureeMin: 60, statut: "CONFIRME" }, // après l'envoi
    ];
    expect(finDeVisite(rdvs, null, D("2026-12-08T15:00:00Z"))?.toISOString()).toBe("2026-12-05T16:00:00.000Z");
  });

  it("aucune visite : null", () => {
    expect(finDeVisite([], null)).toBeNull();
  });
});

describe("délais", () => {
  it("visite → soumission en jours (une décimale)", () => {
    expect(delaiVisiteSoumissionJours(D("2026-12-05T16:00:00Z"), D("2026-12-08T04:00:00Z"))).toBe(2.5);
    expect(delaiVisiteSoumissionJours(null, D("2026-12-08T04:00:00Z"))).toBeNull();
    expect(delaiVisiteSoumissionJours(D("2026-12-08T04:00:00Z"), D("2026-12-05T16:00:00Z"))).toBeNull();
  });

  it("« Visite il y a N j » et retard à 72 h", () => {
    const fin = D("2026-12-05T16:00:00Z");
    expect(joursDepuisVisite(fin, D("2026-12-09T17:00:00Z"))).toBe(4);
    expect(visiteEnRetard(fin, null, D("2026-12-08T17:00:00Z"))).toBe(true);
    expect(visiteEnRetard(fin, null, D("2026-12-07T17:00:00Z"))).toBe(false);
    expect(visiteEnRetard(fin, D("2026-12-06T17:00:00Z"), D("2026-12-09T17:00:00Z"))).toBe(false);
  });

  it("médiane et moyenne", () => {
    expect(mediane([3, 1, 2])).toBe(2);
    expect(mediane([4, 1, 3, 2])).toBe(2.5);
    expect(mediane([])).toBeNull();
    expect(moyenne([1, 2, 6])).toBe(3);
    expect(moyenne([])).toBeNull();
  });
});
