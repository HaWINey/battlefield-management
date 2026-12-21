import { describe, expect, it } from "vitest";
import { estClientRepete, estLeadValide, raisonInvalide, sourceRendement, type EntreeSource } from "./sources";

const e = (o: Partial<EntreeSource>): EntreeSource => ({ source: null, metaLeadgen: false, canalSite: null, touche: null, clientRepete: false, ...o });

describe("source unique d'un lead (L7-01)", () => {
  it("formulaire Meta d'abord, même avec une visite du site reliée", () => {
    expect(sourceRendement(e({ source: "PUBLICITE", metaLeadgen: true, canalSite: "Google" }))).toBe("Facebook / Instagram (pub)");
  });

  it("visite du site reliée : canal de la visite", () => {
    expect(sourceRendement(e({ source: "WEB", canalSite: "Google Ads" }))).toBe("Google Ads");
  });

  it("touche retenue (attribution par contact) : comme le calcul unique du coût par lead", () => {
    expect(sourceRendement(e({ source: "WEB", touche: { source: "PUBLICITE", canal: "meta_lead_ads", metaAdId: "ad1", gclid: null } }))).toBe("Facebook / Instagram (pub)");
    expect(sourceRendement(e({ touche: { source: "WEB", canal: "formulaire site", metaAdId: null, gclid: null }, canalSite: "Google Ads" }))).toBe("Google Ads");
  });

  it("lead acheté et porte-à-porte : toujours leur source", () => {
    expect(sourceRendement(e({ source: "SOUMISSION_RENOVATION", canalSite: "Google" }))).toBe("SoumissionRénovation (achetés)");
    expect(sourceRendement(e({ source: "PORTE_A_PORTE" }))).toBe("Porte-à-porte");
  });

  it("client répété : avant « Référence » et avant « Non attribué », pas avant une vraie source", () => {
    expect(sourceRendement(e({ source: "REFERENCE", clientRepete: true }))).toBe("Client répété");
    expect(sourceRendement(e({ source: null, clientRepete: true }))).toBe("Client répété");
    expect(sourceRendement(e({ source: "PUBLICITE", clientRepete: true }))).toBe("Publicité (plateforme inconnue)");
    expect(sourceRendement(e({ source: "REFERENCE" }))).toBe("Référence");
    expect(sourceRendement(e({}))).toBe("Non attribué");
  });

  it("client répété = projet signé AVANT la création du lead", () => {
    const cree = new Date("2026-12-01T12:00:00Z");
    expect(estClientRepete(cree, new Date("2026-06-01T12:00:00Z"))).toBe(true);
    expect(estClientRepete(cree, new Date("2026-12-05T12:00:00Z"))).toBe(false);
    expect(estClientRepete(cree, null)).toBe(false);
  });
});

describe("lead valide (L7-01, Q2)", () => {
  const base = { titre: "Jean Tremblay", description: null, details: null, telephone: null, archivedAt: null, prospection: false };
  it("lead ordinaire : valide", () => {
    expect(estLeadValide(base)).toBe(true);
  });
  it("archivé, prospection, bidon : exclus", () => {
    expect(raisonInvalide({ ...base, archivedAt: new Date() })).toBe("Archivé");
    expect(raisonInvalide({ ...base, prospection: true })).toBe("Prospection");
    expect(raisonInvalide({ ...base, titre: "Test lead" })).not.toBeNull();
  });
});
