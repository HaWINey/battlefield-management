import { describe, expect, it } from "vitest";
import { contientMontant, peutContenirMontants, textoSansMontant } from "./transactionnels";

/** Module 16 (R18, R19) — détection des montants : jamais de prix dans un texto ni dans un courriel ordinaire. */
describe("contientMontant", () => {
  it("détecte les montants, avec espaces ordinaires, insécables ou fines (Intl fr-CA)", () => {
    for (const t of ["Dépôt : 1 149,75 $", "Dépôt : 1 149,75 $", "Dépôt : 1 149,75 $", "$500", "$ 500", "500$", "500 $", "500 dollars", "1 dollar", "4599 CAD", "Total 4,599.00$"]) {
      expect(contientMontant(t), t).toBe(true);
    }
  });
  it("faux positifs évités : dates, numéros de soumission, téléphones, heures", () => {
    for (const t of ["Début le 15 janvier 2027.", "Soumission SOU-2026-0106", "Appelez-nous au 418 555-0101", "+1 581 555-0199", "Nous vous appelons d'ici 48 h.", "Durée prévue : 3 jours ouvrables", "Merci Julie ! Votre projet est confirmé."]) {
      expect(contientMontant(t), t).toBe(false);
    }
  });
});

describe("textoSansMontant", () => {
  it("laisse passer un texto sans montant, refuse un texto avec montant", () => {
    expect(textoSansMontant("Votre projet est confirmé pour le 15 janvier 2027.")).toBe("Votre projet est confirmé pour le 15 janvier 2027.");
    expect(() => textoSansMontant("Dépôt de 1 149,75 $ à verser")).toThrow(/montant/);
  });
});

describe("peutContenirMontants", () => {
  it("seuls les gabarits transactionnels", () => {
    expect(peutContenirMontants("confirmation_signature")).toBe(true);
    expect(peutContenirMontants("facture")).toBe(true);
    expect(peutContenirMontants("rappel_depot")).toBe(false);
  });
});
