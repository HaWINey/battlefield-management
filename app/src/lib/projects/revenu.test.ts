import { describe, expect, it } from "vitest";
import { calculerRevenu } from "./revenu";

const sou = (o: Partial<{ id: string; numero: string; status: string; sousTotal: number; signedAt: Date }> = {}) => ({ numero: "SOU-2026-0106", status: "ACCEPTE", sousTotal: 3375, signedAt: new Date("2026-11-27T21:40:00Z"), ...o });

describe("revenu d'un projet (jamais Project.budget)", () => {
  it("soumission acceptée sans facture : sous-total HT de la soumission", () => {
    expect(calculerRevenu({ factures: [], soumissions: [sou(), sou({ numero: "SOU-2026-0094", status: "BROUILLON", sousTotal: 9999 })], avenants: [], termine: false }))
      .toMatchObject({ montant: 3375, source: "soumission", libelle: "soumission SOU-2026-0106", vendu: 3375, facture: 0 });
  });
  it("avenants acceptés ajoutés ; brouillons et refusés ignorés", () => {
    const r = calculerRevenu({ factures: [], soumissions: [sou()], avenants: [{ montant: 500, status: "ACCEPTE" }, { montant: 900, status: "BROUILLON" }, { montant: 300, status: "REFUSE" }], termine: false });
    expect(r).toMatchObject({ montant: 3875, libelle: "soumission SOU-2026-0106 + 1 avenant" });
  });
  it("factures qui couvrent la soumission : total HT des factures (annulées et brouillons exclus)", () => {
    const r = calculerRevenu({ factures: [{ sousTotal: 675, statut: "PAYEE" }, { sousTotal: 2800, statut: "ENVOYEE" }, { sousTotal: 5000, statut: "ANNULEE" }, { sousTotal: 100, statut: "BROUILLON" }], soumissions: [sou()], avenants: [], termine: false });
    expect(r).toMatchObject({ montant: 3475, source: "factures", libelle: "factures", facture: 3475 });
  });
  it("facturation partielle en cours de chantier (facture du dépôt) : le revenu reste la soumission ; projet terminé : les factures", () => {
    const base = { factures: [{ sousTotal: 675, statut: "PAYEE" }], soumissions: [sou()], avenants: [] };
    expect(calculerRevenu({ ...base, termine: false })).toMatchObject({ montant: 3375, source: "soumission", facture: 675 });
    expect(calculerRevenu({ ...base, termine: true })).toMatchObject({ montant: 675, source: "factures" });
  });
  it("factures sans soumission acceptée : les factures ; rien du tout : 0, « aucune soumission acceptée »", () => {
    expect(calculerRevenu({ factures: [{ sousTotal: 1200, statut: "ENVOYEE" }], soumissions: [sou({ status: "ENVOYE" })], avenants: [], termine: false })).toMatchObject({ montant: 1200, source: "factures" });
    expect(calculerRevenu({ factures: [], soumissions: [sou({ status: "ENVOYE" })], avenants: [], termine: false })).toMatchObject({ montant: 0, source: "aucune", libelle: "aucune soumission acceptée" });
  });
  it("plusieurs soumissions acceptées dans le même projet : additionnées (au cent), nommées dans l'ordre de signature", () => {
    const r = calculerRevenu({ factures: [], soumissions: [sou({ numero: "B", sousTotal: 2000.1, signedAt: new Date("2026-11-01") }), sou({ numero: "A", sousTotal: 1000.2, signedAt: new Date("2026-10-01") }), sou({ numero: "C", status: "REFUSE", sousTotal: 50 })], avenants: [{ montant: 0.1, status: "ACCEPTE" }], termine: false });
    expect(r).toMatchObject({ montant: 3000.4, vendu: 3000.4, soumission: "A + B", libelle: "soumissions A + B + 1 avenant", source: "soumission" });
  });
  it("soumission du plan nommée en premier", () => {
    const r = calculerRevenu({ factures: [], soumissions: [sou({ id: "a", numero: "A", signedAt: new Date("2026-10-01") }), sou({ id: "b", numero: "B", signedAt: new Date("2026-11-01") })], quoteIdDuPlan: "b", avenants: [], termine: false });
    expect(r.soumission).toBe("B + A");
    expect(r.montant).toBe(6750);
  });
  it("facture partielle de la 1re soumission seulement : le revenu reste la somme des deux", () => {
    const r = calculerRevenu({ factures: [{ sousTotal: 3375, statut: "PAYEE" }], soumissions: [sou(), sou({ numero: "SOU-2026-0120", sousTotal: 1200, signedAt: new Date("2026-12-01") })], avenants: [], termine: false });
    expect(r).toMatchObject({ montant: 4575, source: "soumission", facture: 3375 });
  });
});
