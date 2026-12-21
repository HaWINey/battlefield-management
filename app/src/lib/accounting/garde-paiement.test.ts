import { describe, expect, it } from "vitest";
import { refusPaiement, resteDu } from "./garde-paiement";

const base = { statut: "ENVOYEE", total: 100, dejaPaye: 0, montant: 100 };

describe("L1-09 — refusPaiement", () => {
  it("permet un paiement complet, partiel, et le dernier cent de tolérance", () => {
    expect(refusPaiement(base)).toBeNull();
    expect(refusPaiement({ ...base, montant: 40 })).toBeNull();
    expect(refusPaiement({ ...base, dejaPaye: 60, montant: 40 })).toBeNull();
    expect(refusPaiement({ ...base, montant: 100.01 })).toBeNull();
    expect(refusPaiement({ ...base, statut: "EN_RETARD" })).toBeNull();
    expect(refusPaiement({ ...base, statut: "A_PAYER" })).toBeNull();
  });

  it("refuse brouillon, annulée et payée", () => {
    expect(refusPaiement({ ...base, statut: "BROUILLON" })).toMatch(/brouillon/);
    expect(refusPaiement({ ...base, statut: "ANNULEE" })).toMatch(/annulée/);
    expect(refusPaiement({ ...base, statut: "PAYEE" })).toMatch(/déjà payée/);
  });

  it("refuse un montant nul ou invalide", () => {
    expect(refusPaiement({ ...base, montant: 0 })).toMatch(/nul/);
    expect(refusPaiement({ ...base, montant: 0.001 })).toMatch(/nul/);
    expect(refusPaiement({ ...base, montant: Number.NaN })).toMatch(/nul/);
  });

  it("refuse une facture à 0 $", () => {
    expect(refusPaiement({ ...base, total: 0, montant: 10 })).toMatch(/0 \$/);
  });

  it("refuse un montant de signe contraire au total", () => {
    expect(refusPaiement({ ...base, montant: -10 })).toMatch(/négatif/);
    expect(refusPaiement({ ...base, total: -50, montant: 50 })).toMatch(/Note de crédit/);
  });

  it("refuse un dépassement du reste dû (double paiement)", () => {
    expect(refusPaiement({ ...base, montant: 100.02 })).toMatch(/supérieur au reste dû/);
    expect(refusPaiement({ ...base, dejaPaye: 60, montant: 41 })).toMatch(/40,00 \$/);
    // Facture soldée mais restée ENVOYEE (ancien doublon) : plus rien à payer.
    expect(refusPaiement({ ...base, dejaPaye: 100, montant: 100 })).toMatch(/aucun reste dû/);
    expect(refusPaiement({ ...base, dejaPaye: 150, montant: 10 })).toMatch(/aucun reste dû/);
  });

  it("note de crédit (total négatif) : remboursement négatif permis jusqu'au reste dû", () => {
    const nc = { statut: "ENVOYEE", total: -50, dejaPaye: 0, montant: -50 };
    expect(refusPaiement(nc)).toBeNull();
    expect(refusPaiement({ ...nc, montant: -20 })).toBeNull();
    expect(refusPaiement({ ...nc, dejaPaye: -30, montant: -20 })).toBeNull();
    expect(refusPaiement({ ...nc, dejaPaye: -30, montant: -21 })).toMatch(/supérieur au reste dû/);
    expect(refusPaiement({ ...nc, dejaPaye: -50, montant: -1 })).toMatch(/aucun reste dû/);
  });
});

describe("L1-09 — resteDu", () => {
  it("arrondit au cent et garde le signe du total", () => {
    expect(resteDu(114.98, 14.97)).toBe(100.01);
    expect(resteDu(-50, -20)).toBe(-30);
    expect(resteDu(0.3, 0.1)).toBe(0.2);
  });
});
