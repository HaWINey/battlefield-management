import { describe, expect, it } from "vitest";
import { htmlRecu, soldeApresPaiements } from "./recu-paiement";
import { peutContenirMontants } from "@/lib/courriel/transactionnels";

describe("reçu de paiement", () => {
  it("total payé et solde après les encaissements (au cent près)", () => {
    expect(soldeApresPaiements(1149.75, [229.95])).toEqual({ paye: 229.95, solde: 919.8, reglee: false });
    expect(soldeApresPaiements(1149.75, [229.95, 919.8])).toEqual({ paye: 1149.75, solde: 0, reglee: true });
    expect(soldeApresPaiements(100, [])).toEqual({ paye: 0, solde: 100, reglee: false });
  });
  it("montant reçu, facture, solde restant et lien de la facture ; texte du client échappé", () => {
    const r = htmlRecu({ prenom: "<Anne>", entreprise: "Exemple", signature: "L'équipe Exemple", numeroPaiement: "PAY-0042", numeroFacture: "FAC-0010", date: new Date("2026-12-01T17:00:00Z"), montant: 229.95, total: 1149.75, paye: 229.95, solde: 919.8, lienFacture: "https://exemple.test/f?a=1&b=2", projet: "Salle de bain" });
    expect(r.sujet).toBe("Reçu de paiement PAY-0042 — Exemple");
    expect(r.html).toContain("&lt;Anne&gt;");
    expect(r.html).toMatch(/229,95/);
    expect(r.html).toMatch(/919,80/);
    expect(r.html).toContain("FAC-0010");
    expect(r.html).toContain("1 décembre 2026");
    expect(r.html).toContain("https://exemple.test/f?a=1&amp;b=2");
  });
  it("facture réglée : aucun solde ; le gabarit fait partie des courriels qui peuvent contenir un montant", () => {
    const r = htmlRecu({ prenom: "Anne", entreprise: "Exemple", signature: "Exemple", numeroPaiement: "PAY-1", numeroFacture: "FAC-1", date: new Date(), montant: 100, total: 100, paye: 100, solde: 0, lienFacture: "https://x", projet: null });
    expect(r.html).toContain("Aucun : facture réglée");
    expect(peutContenirMontants("recu_paiement")).toBe(true);
  });
});
