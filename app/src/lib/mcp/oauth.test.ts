import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/reglages", () => ({ reglagesPlateforme: () => ({ lire: async () => "1", ecrire: async () => undefined }) }));

import { baseUrl, metadonneesServeur, urlRetour } from "./oauth";

describe("RFC 9207 : paramètre iss de la réponse d'autorisation", () => {
  it("annoncé dans les métadonnées du serveur d'autorisation", () => {
    const m = metadonneesServeur();
    expect(m.authorization_response_iss_parameter_supported).toBe(true);
    expect(m.issuer).toBe(baseUrl());
  });

  it("présent dans le retour avec code ET dans le retour d'erreur, égal à l'issuer", () => {
    const ok = new URL(urlRetour("https://chatgpt.com/connector_platform_oauth_redirect", { code: "bma.x.y", state: "s1" }));
    expect(ok.searchParams.get("code")).toBe("bma.x.y");
    expect(ok.searchParams.get("state")).toBe("s1");
    expect(ok.searchParams.get("iss")).toBe(metadonneesServeur().issuer);
    const refus = new URL(urlRetour("https://claude.ai/api/mcp/auth_callback", { error: "access_denied", state: "" }));
    expect(refus.searchParams.get("error")).toBe("access_denied");
    expect(refus.searchParams.has("state")).toBe(false);
    expect(refus.searchParams.get("iss")).toBe(baseUrl());
  });

  it("un iss glissé dans les paramètres ne remplace pas le nôtre", () => {
    const u = new URL(urlRetour("https://claude.ai/cb", { code: "c", iss: "https://pirate.example" }));
    expect(u.searchParams.getAll("iss")).toEqual([baseUrl()]);
  });
});
