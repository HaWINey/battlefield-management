import { afterEach, describe, expect, it, vi } from "vitest";
import { chiffrer, dechiffrer } from "./chiffrement";

afterEach(() => vi.unstubAllEnvs());
const CLE = Buffer.alloc(32, 7).toString("base64");

describe("R8 — chiffrement des secrets (AES-256-GCM)", () => {
  it("R8 — aller-retour, IV différent à chaque fois", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", CLE);
    const a = chiffrer("JBSWY3DPEHPK3PXP");
    expect(a).not.toContain("JBSWY3DPEHPK3PXP");
    expect(chiffrer("JBSWY3DPEHPK3PXP")).not.toBe(a);
    expect(dechiffrer(a)).toBe("JBSWY3DPEHPK3PXP");
  });
  it("R8 — donnée altérée ou mauvaise clé → exception", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", CLE);
    const a = chiffrer("secret");
    const p = a.split(":"); p[3] = Buffer.from("autre").toString("base64url");
    expect(() => dechiffrer(p.join(":"))).toThrow();
    vi.stubEnv("APP_ENCRYPTION_KEY", Buffer.alloc(32, 9).toString("base64"));
    expect(() => dechiffrer(a)).toThrow();
  });
  it("R8 — sans clé : refus explicite", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", "");
    expect(() => chiffrer("x")).toThrow(/APP_ENCRYPTION_KEY/);
  });
});
