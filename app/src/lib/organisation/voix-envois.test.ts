/**
 * Hors opératrice : list_price_items refusé (grille de Exemple) ; texto sans Twilio refusé AVANT de réserver le quota.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ org: "org_b", reserver: vi.fn(async () => undefined), envoyer: vi.fn(async () => "SM1") }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => h.org }));
vi.mock("@/lib/acces/quotas", async (orig) => ({ ...(await orig<typeof import("@/lib/acces/quotas")>()), reserverTexto: h.reserver }));
// Lot I0 : org_b n'a rien dans son coffre (sans base).
vi.mock("@/lib/integrations/coffre", () => ({ lireIntegration: async () => null }));
// Garde d'envoi (L1-01) : testée à part (lib/envoi/garde.test.ts) ; ici, laissée passer sans base.
vi.mock("@/lib/envoi/garde", () => ({ garderEnvoi: async () => undefined }));
vi.mock("@/lib/twilio", async (orig) => ({ ...(await orig<typeof import("@/lib/twilio")>()), envoyerSmsTwilio: h.envoyer }));

import { sendText } from "@/lib/sms";
import { ERREUR_GRILLE_OPERATRICE, MCP_TOOLS } from "@/lib/mcp/tools";

afterEach(() => {
  h.org = "org_b";
  h.reserver.mockClear();
  h.envoyer.mockClear();
  vi.unstubAllEnvs();
});

describe("12. textos sans Twilio", () => {
  it("autre organisation : refus AVANT la réservation du quota, rien envoyé", async () => {
    vi.stubEnv("SMS_ENABLED", "true");
    await expect(sendText("SMS;-;+14185551234", "Bonjour", { categorie: "INTERNE" })).rejects.toThrow(/twilio/i);
    expect(h.reserver).not.toHaveBeenCalled();
    expect(h.envoyer).not.toHaveBeenCalled();
  });
  it("Exemple : quota réservé puis envoi (inchangé)", async () => {
    h.org = "org_principale";
    vi.stubEnv("SMS_ENABLED", "true");
    await expect(sendText("SMS;-;+14185551234", "Bonjour", { categorie: "INTERNE" })).resolves.toEqual({ chatGuid: "SMS;-;+14185551234", providerId: "SM1" });
    expect(h.reserver).toHaveBeenCalledOnce();
  });
});

describe("6. list_price_items (MCP)", () => {
  const outil = MCP_TOOLS.find((t) => t.name === "list_price_items")!;
  it("autre organisation : erreur claire, aucune donnée de la grille", async () => {
    const r = (await outil.handler({})) as Record<string, unknown>;
    expect(r).toEqual({ error: ERREUR_GRILLE_OPERATRICE });
    expect(ERREUR_GRILLE_OPERATRICE).toMatch(/propre à l'opératrice/);
  });
  it("descriptions neutres (ni Exemple, ni l'admin, ni Jean)", () => {
    expect(outil.description).not.toMatch(/\bOperatrice\b|\bAdmin\b|Jean/);
    const lead = MCP_TOOLS.find((t) => t.name === "create_lead")!;
    expect(JSON.stringify(lead.inputSchema)).not.toMatch(/\bAdmin\b|Jean/);
  });
});
