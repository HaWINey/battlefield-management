import { describe, expect, it } from "vitest";
import { SANS_DEPENSE, cataloguer, motsCles, ressemblance } from "./cataloguer";

/** Libellés au format d'un relevé de portail bancaire, en anglais, + équivalents français. */
describe("cataloguer — libellés réels", () => {
  it("achat par carte de débit : marchand extrait", () => {
    expect(cataloguer("Purchase /PUB DU TRACEL", -12.3)).toEqual({ categorie: "ACHAT", contrepartie: "PUB DU TRACEL" });
    expect(cataloguer("Purchase /BRUNET 5120", -37.92)).toEqual({ categorie: "ACHAT", contrepartie: "BRUNET 5120" });
    expect(cataloguer("Achat /CANAC QUEBEC", -210.5)).toEqual({ categorie: "ACHAT", contrepartie: "CANAC QUEBEC" });
  });

  it("virement Interac envoyé / reçu : personne extraite", () => {
    expect(cataloguer("Interac e-Transfer to /Léo Exemple /", -130)).toEqual({ categorie: "VIREMENT_ENVOYE", contrepartie: "Léo Exemple" });
    expect(cataloguer("Interac e-Transfer to /Jean /", -60)).toEqual({ categorie: "VIREMENT_ENVOYE", contrepartie: "Jean" });
    expect(cataloguer("Interac e-Transfer from /Elite Sim Raci/", 58.71)).toEqual({ categorie: "VIREMENT_RECU", contrepartie: "Elite Sim Raci" });
    expect(cataloguer("Virement Interac à /Jean Tremblay /", -500)).toMatchObject({ categorie: "VIREMENT_ENVOYE", contrepartie: "Jean Tremblay" });
    expect(cataloguer("Virement Interac de /Client ABC/", 1200)).toMatchObject({ categorie: "VIREMENT_RECU", contrepartie: "Client ABC" });
  });

  it("paiement de la carte de crédit : jamais une dépense", () => {
    const c = cataloguer("Bill payment - AccèsD - Internet /VISA DESJARDINS QC", -1014.42);
    expect(c).toEqual({ categorie: "PAIEMENT_CARTE", contrepartie: "VISA DESJARDINS QC" });
    expect(SANS_DEPENSE.has(c.categorie)).toBe(true);
  });

  it("paiement de facture à un fournisseur ou au gouvernement", () => {
    expect(cataloguer("Bill payment - AccèsD - Internet /HYDRO-QUEBEC", -180)).toMatchObject({ categorie: "PAIEMENT_FACTURE", contrepartie: "HYDRO-QUEBEC" });
    expect(cataloguer("Bill payment - AccèsD - Internet /REVENU QUEBEC TPS-TVQ", -900)).toMatchObject({ categorie: "GOUVERNEMENT" });
    expect(cataloguer("Paiement de facture - AccèsD /CNESST", -300)).toMatchObject({ categorie: "GOUVERNEMENT" });
  });

  it("frais bancaires", () => {
    expect(cataloguer("Fixed service charges", -5.95)).toEqual({ categorie: "FRAIS_BANCAIRES", contrepartie: null });
    expect(cataloguer("Frais fixes d'utilisation", -5.95)).toMatchObject({ categorie: "FRAIS_BANCAIRES" });
  });

  it("dépôt, retrait, transfert, prélèvement, paie", () => {
    expect(cataloguer("Deposit at ATM", 400)).toMatchObject({ categorie: "DEPOT" });
    expect(cataloguer("Withdrawal at ATM", -100)).toMatchObject({ categorie: "RETRAIT" });
    expect(cataloguer("Transfer to folio 130228", -1000)).toMatchObject({ categorie: "TRANSFERT_INTERNE" });
    expect(cataloguer("Preauthorized debit /INTACT ASSURANCE", -212)).toMatchObject({ categorie: "PRELEVEMENT", contrepartie: "INTACT ASSURANCE" });
    expect(cataloguer("Preauthorized debit /EMPLOYEUR D PAIE", -2400)).toMatchObject({ categorie: "PAIE" });
  });

  it("une entrée d'argent n'est jamais classée « achat »", () => {
    expect(cataloguer("Purchase /CANAC REMBOURSEMENT", 45).categorie).not.toBe("ACHAT");
  });

  it("libellé inconnu : AUTRE, sans planter", () => {
    expect(cataloguer("XYZ 123", -1)).toEqual({ categorie: "AUTRE", contrepartie: null });
    expect(cataloguer("", 0).categorie).toBe("AUTRE");
  });
});

describe("ressemblance contrepartie ↔ fournisseur du CRM", () => {
  it("mots-clés : sans chiffres seuls, sans mots vides", () => {
    expect(motsCles("BRUNET 5120")).toEqual(["brunet"]);
    expect(motsCles("Les Entreprises Canac inc.")).toEqual(["entreprises", "canac"]);
  });
  it("même marchand malgré l'écriture différente", () => {
    expect(ressemblance("BRUNET 5120", "Pharmacie Brunet")).toBe(1);
    expect(ressemblance("CANAC QUEBEC", "Canac")).toBe(1);
    expect(ressemblance("PETRO-CANADA 1234", "Petro Canada")).toBeGreaterThanOrEqual(0.5);
  });
  it("marchands différents : 0", () => {
    expect(ressemblance("BRUNET 5120", "Rona")).toBe(0);
    expect(ressemblance(null, "Rona")).toBe(0);
  });
});
