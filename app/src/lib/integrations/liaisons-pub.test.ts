/**
 * Lots I4 / I3 — liaisons pub par accès partenaire (sans base) : saisie des numéros, numéros réservés (Exemple, MCC),
 * états, numéros lisibles (ACTIVE seulement), configuration montrée aux entreprises (aucun secret).
 */
import { describe, expect, it } from "vitest";
import {
  configPartenaire,
  estLisible,
  estReserve,
  etatSelonLienGoogle,
  normaliserNumero,
  numeroAffiche,
  numerosLisibles,
  peutApprouver,
  peutVerifier,
  typesDe,
} from "./liaisons-pub";

const ENV = {
  GOOGLE_ADS_CUSTOMER_ID: "555-000-1234",
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: "555-000-9876",
  META_AD_ACCOUNT_ID: "act_123456789012345",
  META_PAGE_ID: "123456789",
  META_PIXEL_ID: "987654321",
  META_SYSTEM_USER_TOKEN: "EAAB-secret-de-la-plateforme",
  META_BUSINESS_ID: "1122334455",
};

describe("saisie des numéros", () => {
  it("Google : 10 chiffres, tirets et espaces ignorés", () => {
    expect(normaliserNumero("GOOGLE_ADS_CLIENT", " 123-456 7890 ")).toEqual({ ok: true, numero: "1234567890" });
    expect(normaliserNumero("GOOGLE_ADS_CLIENT", "123-456-789").ok).toBe(false);
    expect(normaliserNumero("GOOGLE_ADS_CLIENT", "abc").ok).toBe(false);
  });
  it("Meta : chiffres seulement, « act_ » retiré du compte pub", () => {
    expect(normaliserNumero("META_COMPTE_PUB", "act_1234567890")).toEqual({ ok: true, numero: "1234567890" });
    expect(normaliserNumero("META_PAGE", "act_123456").ok).toBe(false);
    expect(normaliserNumero("META_PIXEL", "12 34").ok).toBe(false);
    expect(normaliserNumero("META_PAGE", "").ok).toBe(false);
  });
  it("affichage", () => {
    expect(numeroAffiche("GOOGLE_ADS_CLIENT", "1234567890")).toBe("123-456-7890");
    expect(numeroAffiche("META_COMPTE_PUB", "42")).toBe("act_42");
  });
});

describe("numéros réservés (Exemple et la plateforme)", () => {
  it("comptes de Exemple et MCC refusés, quel que soit le format saisi", () => {
    expect(estReserve("GOOGLE_ADS_CLIENT", "5550001234", ENV)).toBe(true);
    expect(estReserve("GOOGLE_ADS_CLIENT", "5550009876", ENV)).toBe(true);
    expect(estReserve("META_COMPTE_PUB", "123456789012345", ENV)).toBe(true);
    expect(estReserve("META_PAGE", "123456789", ENV)).toBe(true);
    expect(estReserve("META_PIXEL", "987654321", ENV)).toBe(true);
    expect(estReserve("META_PAGE", "555555555", ENV)).toBe(false);
  });
  it("sans .env : rien de réservé (aucune valeur vide ne bloque tout)", () => {
    expect(estReserve("META_PAGE", "123", {})).toBe(false);
  });
});

describe("états", () => {
  it("seule ACTIVE est lue", () => {
    for (const e of ["DEMANDEE", "APPROUVEE", "INVITATION_ENVOYEE", "REFUSEE", "RETIREE"] as const) expect(estLisible(e)).toBe(false);
    expect(estLisible("ACTIVE")).toBe(true);
  });
  it("rien n'est vérifié avant l'approbation", () => {
    expect(peutVerifier("DEMANDEE")).toBe(false);
    expect(peutVerifier("REFUSEE")).toBe(false);
    expect(peutVerifier("APPROUVEE")).toBe(true);
    expect(peutApprouver("DEMANDEE")).toBe(true);
    expect(peutApprouver("ACTIVE")).toBe(false);
  });
  it("numéros lisibles = liaisons ACTIVE seulement", () => {
    const n = numerosLisibles([
      { type: "GOOGLE_ADS_CLIENT", numero: "1111111111", etat: "INVITATION_ENVOYEE" },
      { type: "META_PAGE", numero: "222", etat: "ACTIVE" },
      { type: "META_COMPTE_PUB", numero: "333", etat: "DEMANDEE" },
      { type: "META_PIXEL", numero: "444", etat: "RETIREE" },
    ]);
    expect(n).toEqual({ metaPageId: "222" });
  });
  it("lien Google → état", () => {
    expect(etatSelonLienGoogle("ACTIVE")).toBe("ACTIVE");
    expect(etatSelonLienGoogle("PENDING")).toBe("INVITATION_ENVOYEE");
    expect(etatSelonLienGoogle("REFUSED")).toBeNull();
    expect(etatSelonLienGoogle(null)).toBeNull();
  });
  it("types par plateforme", () => {
    expect(typesDe("google_ads")).toEqual(["GOOGLE_ADS_CLIENT"]);
    expect(typesDe("meta")).toEqual(["META_COMPTE_PUB", "META_PAGE", "META_PIXEL"]);
  });
});

describe("configuration montrée aux entreprises", () => {
  it("identifiants publics seulement, jamais un jeton", () => {
    const c = configPartenaire(ENV);
    expect(c).toEqual({ mccGoogle: "555-000-9876", nomGestionnaire: "Battlefield Management", businessMeta: "1122334455" });
    expect(JSON.stringify(c)).not.toContain("secret");
  });
  it("ID d'entreprise Meta absent → null (la carte le dit)", () => {
    expect(configPartenaire({}).businessMeta).toBeNull();
    expect(configPartenaire({}).mccGoogle).toBeNull();
    expect(configPartenaire({ PLATEFORME_PUB_NOM: "Autre" }).nomGestionnaire).toBe("Autre");
  });
});
