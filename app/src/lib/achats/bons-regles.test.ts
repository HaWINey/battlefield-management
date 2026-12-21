import { describe, expect, it } from "vitest";
import {
  avertissementEcart, borneRecue, ecartFacturePct, engageParPoste, engageRestant, montantFacture, nettoyerLignes, numeroBc,
  peutAnnuler, peutEmettre, peutLierFacture, peutModifier, peutRecevoir, plusGrandNumeroBc, statutApresReception,
} from "./bons-regles";

describe("engagé des bons de commande", () => {
  it("brouillon et annulé : jamais engagés ; émis : montant entier tant que rien n'est facturé", () => {
    expect(engageRestant({ status: "BROUILLON", montant: 1000, factures: [] })).toBe(0);
    expect(engageRestant({ status: "ANNULE", montant: 1000, factures: [] })).toBe(0);
    expect(engageRestant({ status: "ENVOYE", montant: 1000, factures: [] })).toBe(1000);
    expect(engageRestant({ status: "RECU", montant: 1000, factures: [] })).toBe(1000);
  });

  it("facture partielle : l'engagé baisse d'autant ; factures BROUILLON / ANNULEE ignorées ; jamais négatif", () => {
    const factures = [{ statut: "APPROUVEE", sousTotal: 400 }, { statut: "BROUILLON", sousTotal: 300 }, { statut: "ANNULEE", sousTotal: 900 }];
    expect(montantFacture(factures)).toBe(400);
    expect(engageRestant({ status: "RECU_PARTIEL", montant: 1000, factures })).toBe(600);
    expect(engageRestant({ status: "RECU", montant: 1000, factures: [{ statut: "PAYEE", sousTotal: 1050 }] })).toBe(0);
  });

  it("par poste selon le type (matériaux par défaut)", () => {
    expect(engageParPoste([
      { status: "ENVOYE", type: "MATERIAUX", montant: 500, factures: [] },
      { status: "ENVOYE", type: "MATERIAUX", montant: 250.5, factures: [] },
      { status: "RECU", type: "SOUS_TRAITANCE", montant: 3000, factures: [{ statut: "APPROUVEE", sousTotal: 1000 }] },
      { status: "ENVOYE", type: "LOCATION", montant: 200, factures: [{ statut: "APPROUVEE", sousTotal: 200 }] },
      { status: "BROUILLON", type: "LOCATION", montant: 999, factures: [] },
      { status: "ENVOYE", type: "INCONNU", montant: 10, factures: [] },
    ])).toEqual({ materiaux: 760.5, sousTraitance: 2000 });
  });
});

describe("cycle du bon", () => {
  it("transitions permises", () => {
    expect(peutModifier("BROUILLON") && peutEmettre("BROUILLON")).toBe(true);
    expect(peutModifier("ENVOYE") || peutEmettre("ENVOYE")).toBe(false);
    expect(peutRecevoir("ENVOYE") && peutRecevoir("RECU_PARTIEL")).toBe(true);
    expect(peutRecevoir("BROUILLON") || peutRecevoir("RECU") || peutRecevoir("ANNULE")).toBe(false);
    expect(peutLierFacture("ENVOYE") && peutLierFacture("RECU")).toBe(true);
    expect(peutLierFacture("BROUILLON") || peutLierFacture("ANNULE")).toBe(false);
    expect(peutAnnuler("BROUILLON", { recu: false, factures: 0 })).toBe(true);
    expect(peutAnnuler("ENVOYE", { recu: false, factures: 0 })).toBe(true);
    expect(peutAnnuler("ENVOYE", { recu: true, factures: 0 })).toBe(false);
    expect(peutAnnuler("ENVOYE", { recu: false, factures: 1 })).toBe(false);
    expect(peutAnnuler("RECU", { recu: true, factures: 0 })).toBe(false);
  });

  it("réception : rien → null, une partie → RECU_PARTIEL, tout → RECU", () => {
    expect(statutApresReception([{ quantite: 10, quantiteRecue: 0 }])).toBeNull();
    expect(statutApresReception([{ quantite: 10, quantiteRecue: 4 }, { quantite: 2, quantiteRecue: 2 }])).toBe("RECU_PARTIEL");
    expect(statutApresReception([{ quantite: 10, quantiteRecue: 10 }, { quantite: 2, quantiteRecue: 2 }])).toBe("RECU");
    expect(statutApresReception([])).toBeNull();
    expect(borneRecue(12, 10)).toBe(10);
    expect(borneRecue(-3, 10)).toBe(0);
    expect(borneRecue(Number.NaN, 10)).toBe(0);
  });

  it("écart bon / facture : avertissement au-delà de 2 %", () => {
    expect(ecartFacturePct(1000, 1015)).toBe(1.5);
    expect(avertissementEcart(1000, 1015)).toBeNull();
    expect(avertissementEcart(1000, 1030)).toMatch(/\+3 %/);
    expect(avertissementEcart(1000, 900)).toMatch(/10 % \(plus de 2 %\)/);
    expect(avertissementEcart(0, 500)).toBeNull();
  });
});

describe("numéros et saisie", () => {
  it("plus grand BC- + 1, autres formats ignorés", () => {
    expect(plusGrandNumeroBc(["BC-0003", "BC-0010", "PO-99", "BC-x"])).toBe(10);
    expect(plusGrandNumeroBc([])).toBe(0);
    expect(numeroBc(11)).toBe("BC-0011");
  });

  it("lignes nettoyées : description et quantité > 0 obligatoires, virgule décimale, montant arrondi", () => {
    expect(nettoyerLignes([
      { description: " Gypse ", quantite: "2,5", prixUnitaire: "10,4" },
      { description: "", quantite: 1 },
      { description: "Vis", quantite: 0 },
      { description: "Location mini", quantite: 1 },
      "n'importe quoi",
    ])).toEqual([
      { description: "Gypse", quantite: 2.5, prixUnitaire: 10.4, montant: 26 },
      { description: "Location mini", quantite: 1, prixUnitaire: 0, montant: 0 },
    ]);
    expect(nettoyerLignes(null)).toEqual([]);
  });
});
