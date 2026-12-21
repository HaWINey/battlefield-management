import { describe, expect, it } from "vitest";
import { jalonsDepuis, type DonneesJalons } from "./jalons";

const d = (o: Partial<DonneesJalons> = {}): DonneesJalons => ({ status: "PLANIFIE", signature: "2026-11-27", depot: { recuLe: null }, materiel: { total: 13, recus: 0, dernierRecu: null }, dateDebut: "2026-12-01", dateFin: "2026-12-04", facture: 0, vendu: 3375, paye: false, payeLe: null, ...o });
const etats = (j: ReturnType<typeof jalonsDepuis>) => j.map((x) => `${x.cle}:${x.etat}`).join(" ");

describe("frise des jalons d'un projet", () => {
  it("projet signé, dépôt attendu : la signature est faite, le dépôt est le prochain jalon", () => {
    const j = jalonsDepuis(d(), "2026-11-29");
    expect(etats(j)).toBe("signature:fait depot:en_cours materiel:a_venir debut:a_venir fin:a_venir facture:a_venir paye:a_venir");
    expect(j[1]).toMatchObject({ detail: "attendu", date: null });
    expect(j[2].detail).toBe("0 / 13 reçus");
  });
  it("en chantier : dépôt et matériel reçus, début franchi, fin en cours", () => {
    const j = jalonsDepuis(d({ status: "EN_COURS", depot: { recuLe: "2026-11-30" }, materiel: { total: 13, recus: 13, dernierRecu: "2026-11-30" } }), "2026-12-02");
    expect(etats(j)).toBe("signature:fait depot:fait materiel:fait debut:fait fin:en_cours facture:a_venir paye:a_venir");
    expect(j[2]).toMatchObject({ detail: "tout reçu", date: "2026-11-30" });
  });
  it("terminé, facturé en partie, puis payé ; jalons sans objet non montrés", () => {
    const j = jalonsDepuis(d({ status: "TERMINE", depot: null, materiel: null, signature: null, facture: 675 }), "2026-12-10");
    expect(etats(j)).toBe("debut:fait fin:fait facture:en_cours paye:a_venir");
    expect(j[2].detail).toBe("en partie");
    expect(etats(jalonsDepuis(d({ status: "TERMINE", depot: null, materiel: null, facture: 3375, paye: true, payeLe: "2026-12-12" }), "2026-12-13"))).toBe("signature:fait debut:fait fin:fait facture:fait paye:fait");
  });
  it("ancien chantier terminé sans date ni facture mais payé : rien ne reste en attente, pas de « à planifier »", () => {
    const j = jalonsDepuis(d({ status: "TERMINE", signature: null, depot: null, materiel: null, dateDebut: null, dateFin: null, paye: true, payeLe: "2026-09-18" }), "2026-11-30");
    expect(etats(j)).toBe("debut:fait fin:fait facture:fait paye:fait");
    expect(j[0].detail).toBeNull();
  });
  it("fin prévue dépassée et projet sans date", () => {
    expect(jalonsDepuis(d({ depot: { recuLe: "2026-11-28" }, materiel: null }), "2026-12-09").find((x) => x.cle === "fin")?.detail).toBe("prévue, dépassée");
    expect(jalonsDepuis(d({ dateDebut: null, dateFin: null }), "2026-12-01").find((x) => x.cle === "debut")).toMatchObject({ etat: "a_venir", detail: "à planifier" });
  });
});
