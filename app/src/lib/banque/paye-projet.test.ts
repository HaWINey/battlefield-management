import { describe, expect, it } from "vitest";
import { calculerPaye, ttcDepuisHt, type EntreePaye } from "./paye-projet";
import { creneauVirements, texteAvis } from "./virements-clients";
import { partiesQuebec } from "@/lib/fuseau-quebec";

const base = (o: Partial<EntreePaye> = {}): EntreePaye => ({
  soumission: { numero: "SOU-2026-0100", total: 3880.41, versements: [20, 80] },
  avenantsHt: [], factures: [], paiements: [], depot: null, versementsConfirmes: [], ...o,
});

describe("calculerPaye", () => {
  it("dépôt marqué reçu sans facture : compté une fois", () => {
    const r = calculerPaye(base({ depot: { montant: 776.08, recuLe: new Date("2026-11-20T15:00:00Z") } }));
    expect(r).toMatchObject({ attenduTotal: 3880.41, paye: 776.08, reste: 3104.33 });
    expect(r.prochainVersement).toMatchObject({ rang: 2, libelle: "versement 2 de 2", montant: 3104.33 });
    expect(r.versements[0]).toMatchObject({ libelle: "dépôt (versement 1 de 2)", paye: 776.08, reste: 0 });
  });
  it("dépôt dans une facture payée : jamais compté en double", () => {
    const recu = new Date("2026-11-20T15:00:00Z");
    const r = calculerPaye(base({
      depot: { montant: 776.08, recuLe: recu },
      factures: [{ total: 776.08, statut: "PAYEE" }],
      paiements: [{ montant: 776.08, createdAt: new Date(recu.getTime() - 1000) }],
    }));
    expect(r.paye).toBe(776.08);
    expect(r.detail.depotHorsFacture).toBe(0);
  });
  it("avenants acceptés ajoutés en TTC ; versements confirmés comptés", () => {
    expect(ttcDepuisHt(100)).toBe(114.98);
    const r = calculerPaye(base({ avenantsHt: [100], depot: { montant: 776.08, recuLe: new Date() }, versementsConfirmes: [3104.33] }));
    expect(r.attenduTotal).toBe(3995.39);
    expect(r.paye).toBe(3880.41);
    expect(r.reste).toBe(114.98);
    expect(r.prochainVersement).toMatchObject({ libelle: "avenants", montant: 114.98 });
  });
  it("sans modalités de paiement : aucun versement inventé", () => {
    const r = calculerPaye(base({ soumission: { numero: "SOU-1", total: 1000, versements: null } }));
    expect(r.versements).toHaveLength(1);
    expect(r.prochainVersement?.montant).toBe(1000);
  });
  it("deux soumissions signées dans le même projet : attendu = somme, versements de la 2e à la suite", () => {
    const r = calculerPaye(base({ autresSoumissions: [{ numero: "SOU-2026-0120", total: 1149.75, versements: [30, 70] }], avenantsHt: [100], depot: { montant: 776.08, recuLe: new Date() } }));
    expect(r.attenduTotal).toBe(5145.14); // 3880.41 + 1149.75 + 114.98
    expect(r.versements.map((v) => [v.rang, v.libelle, v.montant])).toEqual([
      [1, "dépôt (versement 1 de 2)", 776.08],
      [2, "versement 2 de 2", 3104.33],
      [3, "SOU-2026-0120 : dépôt (versement 1 de 2)", 344.93],
      [4, "SOU-2026-0120 : versement 2 de 2", 804.82],
      [5, "avenants", 114.98],
    ]);
    expect(r.versements.reduce((s, v) => s + Math.round(v.montant * 100), 0) / 100).toBe(r.attenduTotal);
    expect(r.detail.soumission).toBe("SOU-2026-0100 + SOU-2026-0120");
    expect(r.reste).toBe(4369.06);
  });
});

describe("avis et créneaux", () => {
  it("le texto ne contient ni montant ni nom", () => {
    const t = texteAvis(2, 1, "https://crm.test/comptabilite/banque/virements-clients");
    expect(t).toBe("💸 2 virements associés à des clients, 1 à confirmer : https://crm.test/comptabilite/banque/virements-clients");
    expect(t).not.toMatch(/\$|\d+[,.]\d{2}/);
  });
  it("un créneau de 2 h en journée (heure de Québec), rien la nuit", () => {
    expect(creneauVirements(new Date("2026-11-30T15:30:00Z"), partiesQuebec)).toBe("2026-11-30T10"); // 10 h 30 à Québec
    expect(creneauVirements(new Date("2026-11-30T16:59:00Z"), partiesQuebec)).toBe("2026-11-30T10"); // 11 h 59
    expect(creneauVirements(new Date("2026-11-30T06:00:00Z"), partiesQuebec)).toBeNull(); // 1 h
    expect(creneauVirements(new Date("2026-12-01T01:30:00Z"), partiesQuebec)).toBeNull(); // 20 h 30
  });
});
