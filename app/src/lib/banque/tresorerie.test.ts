import { describe, expect, it } from "vitest";
import { calculerTresorerie, type CompteTreso, type TxTreso } from "./tresorerie";

const now = new Date("2026-11-22T12:00:00Z");
const j = (iso: string) => new Date(`${iso}T12:00:00Z`);
const cheque: CompteTreso = { id: "c", nom: "Chèque", glNumero: "1000", nature: "ACTIF", soldeBanque: 2000, soldeLe: j("2026-11-22"), soldeGL: 2000 };
const carte: CompteTreso = { id: "m", nom: "MasterCard", glNumero: "2050", nature: "PASSIF", soldeBanque: -500, soldeLe: j("2026-11-22"), soldeGL: 500 };
const tx = (date: string, montant: number, contrepartie = "X", categorie = "ACHAT", compte = "c"): TxTreso => ({ bankAccountId: compte, date: j(date), montant, categorie, contrepartie, description: contrepartie });

describe("calculerTresorerie", () => {
  it("liquidités = comptes d'actif, dettes = valeur absolue des passifs", () => {
    const r = calculerTresorerie([cheque, carte], [], [], [], now);
    expect(r.liquidites).toBe(2000);
    expect(r.dettes).toBe(500);
  });

  it("le grand livre sert quand la banque n'a jamais été lue ; écart seulement pour l'actif lu", () => {
    const r = calculerTresorerie([{ ...cheque, soldeBanque: null, soldeLe: null, soldeGL: 1500 }, carte], [], [], [], now);
    expect(r.comptes[0]).toMatchObject({ solde: 1500, ecart: null });
    expect(r.comptes[1].ecart).toBeNull();
  });

  it("écart banque / GL signalé", () => {
    const r = calculerTresorerie([{ ...cheque, soldeGL: 1800 }], [], [], [], now);
    expect(r.comptes[0].ecart).toBe(200);
    expect(r.alertes.some((a) => a.type === "ECART_GL")).toBe(true);
  });

  it("mois : exclut transferts internes et paiements de carte", () => {
    const r = calculerTresorerie([cheque], [tx("2026-11-05", 1000, "CLIENT", "VIREMENT_RECU"), tx("2026-11-06", -300, "RONA"), tx("2026-11-07", -400, "VISA", "PAIEMENT_CARTE"), tx("2026-10-30", -999, "RONA")], [], [], now);
    expect(r.mois).toEqual({ entrees: 1000, sorties: 300, net: 700 });
    expect(r.depensesParCategorie).toEqual([{ categorie: "ACHAT", total: 300, nombre: 1 }]);
  });

  it("prévision : point bas négatif = alerte critique en tête", () => {
    const r = calculerTresorerie([cheque], [], [{ numero: "FF-1", tiers: "Fournisseur", du: 2500, echeance: j("2026-11-25") }], [{ numero: "FAC-1", tiers: "Client", du: 1000, echeance: j("2026-12-05") }], now);
    expect(r.prevision).toMatchObject({ depart: 2000, encaissements: 1000, decaissements: 2500, fin: 500, pointBas: -500 });
    expect(r.alertes[0].type).toBe("PREVISION_NEGATIVE");
  });

  it("prévision : ignore ce qui est dû après 30 jours, compte les retards aujourd'hui", () => {
    const r = calculerTresorerie([cheque], [], [{ numero: "A", tiers: "x", du: 100, echeance: j("2026-11-01") }, { numero: "B", tiers: "x", du: 900, echeance: j("2027-02-01") }], [], now);
    expect(r.prevision.decaissements).toBe(100);
  });

  it("doublon : même marchand, même montant, 3 jours ou moins", () => {
    const r = calculerTresorerie([cheque], [tx("2026-11-10", -45.5, "BELL"), tx("2026-11-12", -45.5, "BELL"), tx("2026-11-20", -45.5, "BELL")], [], [], now);
    expect(r.alertes.filter((a) => a.type === "DOUBLON")).toHaveLength(1);
  });

  it("dépense inhabituelle : > 3× la médiane avec au moins 3 précédentes", () => {
    const passe = [tx("2026-08-01", -50, "PETRO"), tx("2026-09-01", -60, "PETRO"), tx("2026-10-01", -55, "PETRO")];
    const r = calculerTresorerie([cheque], [...passe, tx("2026-11-15", -400, "PETRO")], [], [], now);
    expect(r.alertes.some((a) => a.type === "DEPENSE_INHABITUELLE")).toBe(true);
    const r2 = calculerTresorerie([cheque], [...passe.slice(1), tx("2026-11-15", -400, "PETRO")], [], [], now);
    expect(r2.alertes.some((a) => a.type === "DEPENSE_INHABITUELLE")).toBe(false);
  });

  it("pas de « solde bas » sur un compte jamais lu (grand livre vide)", () => {
    const r = calculerTresorerie([{ ...cheque, soldeBanque: null, soldeLe: null, soldeGL: 0 }], [], [], [], now);
    expect(r.alertes.some((a) => a.type === "SOLDE_BAS")).toBe(false);
  });

  it("solde bas et solde périmé", () => {
    const r = calculerTresorerie([{ ...cheque, soldeBanque: 300, soldeGL: 300, soldeLe: j("2026-11-15") }], [], [], [], now);
    expect(r.alertes.map((a) => a.type)).toEqual(expect.arrayContaining(["SOLDE_BAS", "SOLDE_PERIME"]));
  });
});
