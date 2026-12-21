import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale", viderCacheIdentite: () => {} };
});
process.env.AUTH_SECRET = "test-secret";
process.env.AUTH_URL = "https://crm.test";

import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { declarationClient, lienConsentement, lienReferer, nettoyerChamps, validerReference, verifierLienConsentement, verifierLienReferer } from "./reference";

const PNG = `data:image/png;base64,${Buffer.alloc(800, 1).toString("base64")}`;
const base = { prenom: "Luc", nom: "Roy", telephone: "418 555-1234", courriel: "", adresse: "", projets: ["Cuisine"], autre: "", echeance: "", notes: "" };

describe("liens signés", () => {
  it("référer et consentement : signatures distinctes, vérifiées", () => {
    const l = lienReferer("ref1");
    expect(l).toMatch(/^https:\/\/crm\.test\/partenaire\/referer\/ref1\/[0-9a-f]{24}$/);
    const sig = l.split("/").at(-1)!;
    expect(verifierLienReferer("ref1", sig)).toBe(true);
    expect(verifierLienReferer("ref2", sig)).toBe(false);
    expect(verifierLienConsentement("ref1", sig)).toBe(false); // pas interchangeables
    const c = lienConsentement("lead1").split("/").at(-1)!;
    expect(verifierLienConsentement("lead1", c)).toBe(true);
  });
});

describe("nettoyerChamps / validerReference", () => {
  it("projets inconnus retirés, doublons fusionnés, longueurs bornées", () => {
    const c = nettoyerChamps({ prenom: "  Luc ", projets: ["Cuisine", "Cuisine", "Piscine"], notes: "x".repeat(3000) });
    expect(c.prenom).toBe("Luc");
    expect(c.projets).toEqual(["Cuisine"]);
    expect(c.notes.length).toBe(1500);
  });
  it("complet par lien → aucune erreur", () => {
    expect(validerReference(base, "lien", "")).toEqual([]);
  });
  it("sur place sans signature → erreur", () => {
    expect(validerReference(base, "sur_place", "")).toContain("Le client doit signer dans le cadre.");
    expect(validerReference(base, "sur_place", PNG)).toEqual([]);
  });
  it("ni téléphone ni courriel / pas de projet / « Autre » sans précision", () => {
    const e = validerReference({ ...base, telephone: "", projets: ["Autre"] }, "lien", "");
    expect(e).toContain("Un téléphone ou un courriel du client est requis.");
    expect(e).toContain("Précisez le projet « Autre ».");
    expect(validerReference({ ...base, projets: [] }, "lien", "")).toContain("Cochez au moins un type de projet.");
  });
  it("mode inconnu → erreur", () => {
    expect(validerReference(base, "fax", "")).toContain("Choisissez comment le client signe son consentement.");
  });
});

describe("declarationClient", () => {
  it("nomme le partenaire et la commission, sans montant", () => {
    const d = declarationClient("Julie Tremblay", IDENTITE_OPERATRICE);
    expect(d).toContain("Julie Tremblay recevra une commission");
    expect(d).not.toMatch(/\d+\s?%|\$/);
  });
});
