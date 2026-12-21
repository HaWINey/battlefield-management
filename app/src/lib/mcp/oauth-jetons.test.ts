import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HOTES_REDIRECTION_PERMIS, cheminRetourSur, nomClient, pkceValide, redirectionPermise, signer, verifier } from "./oauth-jetons";

const S = "secret-de-test";

describe("signer / verifier", () => {
  it("aller-retour, puis refus si type, secret, signature ou expiration ne vont pas", () => {
    const j = signer(S, "acces", { u: "abc", g: 1, exp: 2000 });
    expect(verifier(S, "acces", j, 1000)).toMatchObject({ u: "abc", g: 1 });
    expect(verifier(S, "renouvellement", j, 1000)).toBeNull(); // un jeton d'accès n'est pas un jeton de renouvellement
    expect(verifier("autre", "acces", j, 1000)).toBeNull();
    expect(verifier(S, "acces", j, 2001)).toBeNull();
    const [p, c, sig] = j.split(".");
    const falsifie = Buffer.from(JSON.stringify({ u: "admin", g: 1, exp: 2000 })).toString("base64url");
    expect(verifier(S, "acces", `${p}.${falsifie}.${sig}`, 1000)).toBeNull();
    expect(verifier(S, "acces", `${p}.${c}`, 1000)).toBeNull();
    expect(verifier(S, "acces", "n'importe quoi", 1000)).toBeNull();
  });
});

describe("pkceValide", () => {
  it("S256 conforme", () => {
    const v = "a".repeat(43) + "-._~B9";
    const ch = createHash("sha256").update(v).digest("base64url");
    expect(pkceValide(v, ch)).toBe(true);
    expect(pkceValide(v + "x", ch)).toBe(false);
    expect(pkceValide("court", createHash("sha256").update("court").digest("base64url"))).toBe(false);
  });
});

describe("redirectionPermise", () => {
  it("Claude (https) et le poste local", () => {
    expect(redirectionPermise("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(redirectionPermise("https://claude.com/api/mcp/auth_callback")).toBe(true);
    expect(redirectionPermise("http://localhost:6274/oauth/callback")).toBe(true);
    expect(redirectionPermise("http://127.0.0.1:33418/callback")).toBe(true);
    expect(redirectionPermise("http://claude.ai/api/mcp/auth_callback")).toBe(false);
    expect(redirectionPermise("https://claude.ai.pirate.com/cb")).toBe(false);
    expect(redirectionPermise("https://evil.com/cb?x=claude.ai")).toBe(false);
    expect(redirectionPermise("https://user@claude.ai/cb")).toBe(false);
    expect(redirectionPermise("javascript:alert(1)")).toBe(false);
  });

  it("ChatGPT et Grok (xAI) : https et hôte exact seulement", () => {
    expect(redirectionPermise("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
    expect(redirectionPermise("https://chatgpt.com/connector/oauth/abc123")).toBe(true);
    expect(redirectionPermise("https://grok.com/oauth/callback")).toBe(true);
    expect(redirectionPermise("https://console.x.ai/oauth/callback")).toBe(true);
    // Sosies, sous-domaines, http, port, identifiants, fragment : refusés.
    expect(redirectionPermise("https://chatgpt.com.evil.tld/connector_platform_oauth_redirect")).toBe(false);
    expect(redirectionPermise("https://sub.chatgpt.com/connector_platform_oauth_redirect")).toBe(false);
    expect(redirectionPermise("http://chatgpt.com/connector_platform_oauth_redirect")).toBe(false);
    expect(redirectionPermise("https://chatgpt.com:8443/connector_platform_oauth_redirect")).toBe(false);
    expect(redirectionPermise("https://evilchatgpt.com/cb")).toBe(false);
    expect(redirectionPermise("https://chatgpt.co/cb")).toBe(false);
    expect(redirectionPermise("https://x.ai/cb")).toBe(false);
    expect(redirectionPermise("https://evil.x.ai/cb")).toBe(false);
    expect(redirectionPermise("https://www.grok.com/cb")).toBe(false);
    expect(redirectionPermise("https://grok.com.evil.tld/cb")).toBe(false);
    expect(redirectionPermise("http://grok.com/cb")).toBe(false);
    expect(redirectionPermise("http://console.x.ai/cb")).toBe(false);
    expect(redirectionPermise("https://user:pw@chatgpt.com/cb")).toBe(false);
    expect(redirectionPermise("https://chatgpt.com/cb#x")).toBe(false);
  });

  it("liste des hôtes : exactement Claude, ChatGPT et Grok", () => {
    expect([...HOTES_REDIRECTION_PERMIS].sort()).toEqual(["chatgpt.com", "claude.ai", "claude.com", "console.x.ai", "grok.com"]);
  });
});

describe("cheminRetourSur", () => {
  const o = "https://crm.example.com";
  it("garde un chemin interne, refuse les autres sites", () => {
    expect(cheminRetourSur("/oauth/authorize?client_id=x&state=y", o)).toBe("/oauth/authorize?client_id=x&state=y");
    expect(cheminRetourSur("https://crm.example.com/oauth/authorize?a=1", o)).toBe("/oauth/authorize?a=1");
    expect(cheminRetourSur("https://evil.com/oauth", o)).toBe("/dashboard");
    expect(cheminRetourSur("//evil.com", o)).toBe("/dashboard");
    expect(cheminRetourSur("/\\evil.com", o)).toBe("/dashboard");
    expect(cheminRetourSur("/login", o)).toBe("/dashboard");
    expect(cheminRetourSur(undefined, o)).toBe("/dashboard");
  });
});

describe("nomClient", () => {
  it("nettoie et borne", () => {
    expect(nomClient("<b>Claude</b>")).toBe("bClaude/b");
    expect(nomClient("")).toBe("Claude");
    expect(nomClient("x".repeat(200))).toHaveLength(80);
  });
});
