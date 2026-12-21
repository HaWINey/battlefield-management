import { describe, expect, it, vi } from "vitest";

// Lot I0 : coffre des autres organisations vide (sans base).
vi.mock("@/lib/integrations/coffre", () => ({ lireIntegration: async () => null }));
vi.mock("@/lib/integrations/liaisons-pub-db", () => ({ numerosPubDe: async () => ({}) })); // aucune liaison pub active
import { CLES_PLATEFORME, estClePlateforme, idReglage } from "@/lib/reglages";
import { accesFichierPermis } from "@/lib/fichiers/appartenance";
import { estOrganisationOperatrice, integrationDe, exigerIntegration, IntegrationAbsente } from "./integrations";
import { organisationsPour } from "./taches";

describe("Lot 6 — réglages de plateforme (lib/reglages.ts)", () => {
  it.each(["sante:gmail-lecture", "alerte-bug:job-SEND_SMS", "carte:appels:2026-11", "mcp_oauth_generation", "gmail:tokens"])("%s = plateforme", (k) => {
    expect(estClePlateforme(k)).toBe(true);
  });
  it.each(["ia:cout:2026-11", "visualiseur:actif", "infolettre:pause", "fournisseur:desabonne:x", "calendar_token", "marketing:googleads:tokens", "partenaires:gmailCurseurMs", "mcp_oauth_generation2"])(
    "%s = organisation",
    (k) => expect(estClePlateforme(k)).toBe(false),
  );
  it("préfixes non vides, clé composite", () => {
    expect(CLES_PLATEFORME.every((p) => p.length > 3)).toBe(true);
    expect(idReglage("o1", "k")).toEqual({ organizationId_key: { organizationId: "o1", key: "k" } });
  });
});

describe("T7.10 R7 — accès aux fichiers servis par nom", () => {
  it("référencé par l'organisation active → servi ; par une autre seulement → refusé", () => {
    expect(accesFichierPermis(["org_b"], "org_b")).toBe(true);
    expect(accesFichierPermis(["org_b"], "org_principale")).toBe(false);
    expect(accesFichierPermis(["org_principale"], "org_b")).toBe(false);
  });
  it("aucune ligne : comme avant pour l'opératrice, refusé ailleurs", () => {
    expect(accesFichierPermis([], "org_principale")).toBe(true);
    expect(accesFichierPermis([], "org_b")).toBe(false);
  });
});

describe("T7.10 R9 — intégrations", () => {
  it("opératrice : configuration .env ; autre organisation : null / IntegrationAbsente", async () => {
    expect(await estOrganisationOperatrice("org_principale")).toBe(true);
    expect(await integrationDe("org_principale", "meta")).not.toBeNull();
    expect(await integrationDe("org_b", "meta")).toBeNull();
    await expect(exigerIntegration("org_b", "twilio")).rejects.toBeInstanceOf(IntegrationAbsente);
  });
  it("tâche de l'opératrice : seulement org_principale (sans base)", async () => {
    expect(await organisationsPour({ operatrice: true })).toEqual(["org_principale"]);
  });
});
