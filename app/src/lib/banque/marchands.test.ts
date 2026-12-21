import { describe, expect, it } from "vitest";
import { cataloguer } from "./cataloguer";
import { cleMarchand, suggerer } from "./marchands";

const carte = (description: string, montant: number) => {
  const c = cataloguer(description, montant, { carte: true });
  return { ...suggerer({ description, montant, categorie: c.categorie, contrepartie: c.contrepartie }, true), categorie: c.categorie };
};

/** Libellés de relevés de carte de crédit (forme réaliste, marchands et villes fictifs ou génériques). */
describe("cataloguer — relevé de carte", () => {
  it("Home Depot n'est pas un dépôt ; un marchand = achat", () => {
    expect(cataloguer("THE HOME DEPOT #7000 QUEBEC QC", -47.53, { carte: true })).toEqual({ categorie: "ACHAT", contrepartie: "THE HOME DEPOT #7000 QUEBEC" });
    expect(cataloguer("Purchase /THE HOME DEPOT #7163", -47.53).categorie).toBe("ACHAT");
  });
  it("paiement reçu, intérêts, remise, guichet", () => {
    expect(cataloguer("PAIEMENT RECU MERCI!", 1200, { carte: true }).categorie).toBe("PAIEMENT_CARTE");
    expect(cataloguer("FRAIS INTERET", -90, { carte: true }).categorie).toBe("INTERETS");
    expect(cataloguer("PROGRAMME REMISE EN ARGENT", 25.32, { carte: true }).categorie).toBe("INTERETS");
    expect(cataloguer("GUICHET JOUR ET NUIT DAY AND NIGHT", -1000, { carte: true }).categorie).toBe("RETRAIT");
  });
});

describe("suggerer — par marchand", () => {
  it("quincaillerie et location : dépense de Exemple, sûre, taxes QC", () => {
    expect(carte("CANAC (00999) VILLE-EXEMPLE QC", -53.7)).toMatchObject({ nature: "ENTREPRISE", sure: true, compte: "5000", taxe: "QC", groupe: "Canac" });
    expect(carte("GROUPE LAMBERT VILLE-EXEMPL QC", -71.47)).toMatchObject({ nature: "ENTREPRISE", compte: "5150" });
    expect(carte("GOOGLE*ADS5550001234 CC GOOGLE.COM CA", -60)).toMatchObject({ nature: "ENTREPRISE", compte: "6330", taxe: "AUCUNE" });
  });
  it("un remboursement chez un marchand n'est jamais appliqué d'office", () => {
    expect(carte("THE HOME DEPOT #7000 QUEBEC QC", 47.53)).toMatchObject({ nature: "ENTREPRISE", sure: false });
  });
  it("voyage, épicerie, paiement de la carte : personnel", () => {
    expect(carte("ALIPAY*TAXI EXEMPLE CHN", -1.79)).toMatchObject({ nature: "PERSONNEL", sure: true });
    expect(carte("TRATTORIA EXEMPLE ROMA ITA", -38.46)).toMatchObject({ nature: "PERSONNEL", groupe: "Achats à l'étranger" });
    expect(carte("IGA EXTRA #9999 QUEBEC QC", -64.05)).toMatchObject({ nature: "PERSONNEL" });
    expect(carte("PAIEMENT RECU MERCI!", 1500)).toMatchObject({ nature: "PERSONNEL", groupe: "Paiements de la carte (par l'admin)" });
  });
  it("ambigus : à décider (essence, dépanneur, logiciels d'IA)", () => {
    expect(carte("PETRO-CANADA 12705 QUEBEC QC", -31.84)).toMatchObject({ nature: "A_VOIR", compte: "6100" });
    expect(carte("COUCHE-TARD #999 VILLE-EXEMPL QC", -4.69)).toMatchObject({ nature: "A_VOIR" });
    expect(carte("CLAUDE.AI SUBSCRIPTION SAN FRANCISCO CA", -32.19)).toMatchObject({ nature: "A_VOIR", compte: "6240" });
  });
  it("virements : jamais par une règle de marchand", () => {
    const c = cataloguer("Interac e-Transfer to /PAVAGE EXEMPLE IN/", -800);
    expect(suggerer({ description: "Interac e-Transfer to /PAVAGE EXEMPLE IN/", montant: -800, ...c }, false)).toMatchObject({ nature: "A_VOIR", sure: false });
  });
  it("clé de groupe sans numéros de magasin", () => {
    expect(cleMarchand("HOTEL EXEMPLE CENTRAL CRI")).toBe("HOTEL EXEMPLE");
    expect(cleMarchand("ALIPAY*MARCHAND EXEMPLE CHN")).toBe("ALIPAY");
  });
});

describe("suggerer — carte de l'entreprise", () => {
  it("le paiement de la Visa de Exemple n'est pas personnel", () => {
    const c = cataloguer("Branch Payment - Thank You", 1014.42, { carte: true });
    expect(c.categorie).toBe("PAIEMENT_CARTE");
    expect(suggerer({ description: "Branch Payment - Thank You", montant: 1014.42, ...c }, true, false)).toMatchObject({ nature: "A_VOIR", groupe: "Paiements de la carte de Exemple" });
    expect(suggerer({ description: "PAIEMENT RECU MERCI!", montant: 1014.42, ...cataloguer("PAIEMENT RECU MERCI!", 1014.42, { carte: true }) }, true)).toMatchObject({ nature: "PERSONNEL" });
  });
});

describe("textes d'aide d'une autre entreprise (audit 2e organisation, F14)", () => {
  const traces = /\bExemple\b|\bAdmin\b|Entreprise B|555-000-1234|581 555-0199/;
  const cas: [string, number, boolean, boolean][] = [
    ["GOOGLE*ADS1234", -50, true, false],
    ["TWILIO INC", -20, true, false],
    ["GSUITE EXEMPLE-CONSTRUCTION", -18, true, false],
    ["OPENROUTER INC", -10, true, false],
    ["PETRO-CANADA 123", -80, true, false],
    ["GOSSELIN PHOTO", -300, true, false],
    ["PAIEMENT RECU MERCI!", 1000, true, true],
    ["PAIEMENT RECU MERCI!", 1000, true, false],
  ];
  it.each(cas)("%s : ni Exemple, ni l'admin, ni ses numéros ; même classement que chez Exemple", (description, montant, estCarte, deAdmin) => {
    const c = cataloguer(description, montant, { carte: estCarte });
    const t = { description, montant, categorie: c.categorie, contrepartie: c.contrepartie };
    const rose = suggerer(t, estCarte, deAdmin);
    const autre = suggerer(t, estCarte, deAdmin, false);
    expect(`${autre.groupe} ${autre.raison}`).not.toMatch(traces);
    expect({ ...autre, groupe: "", raison: "" }).toEqual({ ...rose, groupe: "", raison: "" });
  });
  it("Exemple : textes d'origine inchangés", () => {
    const c = cataloguer("TWILIO INC", -20, { carte: true });
    expect(suggerer({ description: "TWILIO INC", montant: -20, categorie: c.categorie, contrepartie: c.contrepartie }, true, false).raison).toBe("textos de l'entreprise");
  });
});
