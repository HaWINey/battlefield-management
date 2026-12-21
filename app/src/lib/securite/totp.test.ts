import { describe, expect, it } from "vitest";
import { base32Decoder, base32Encoder, codeTotp, verifierTotp, nouveauxCodesSecours, empreinteCodeSecours, nouveauSecretTotp } from "./totp";

// Vecteurs officiels RFC 6238 (annexe B), secret ASCII « 12345678901234567890 », 8 chiffres, SHA-1.
const SECRET = base32Encoder(Buffer.from("12345678901234567890"));

describe("R9 — TOTP (RFC 6238)", () => {
  it("R9 — vecteurs de la RFC 6238", () => {
    expect(codeTotp(SECRET, 59_000, 8)).toBe("94287082");
    expect(codeTotp(SECRET, 1111111109_000, 8)).toBe("07081804");
    expect(codeTotp(SECRET, 1234567890_000, 8)).toBe("89005924");
    expect(codeTotp(SECRET, 20000000000_000, 8)).toBe("65353130");
  });
  it("R9 — base32 aller-retour", () => {
    const b = Buffer.from("bonjour le monde");
    expect(base32Decoder(base32Encoder(b)).equals(b)).toBe(true);
  });
  it("R9 — code valide au pas courant et à ±30 s, refusé à 90 s ou mal formé", () => {
    const s = nouveauSecretTotp();
    const t = 1_700_000_000_000;
    const code = codeTotp(s, t);
    expect(verifierTotp(s, code, t)).toBe(true);
    expect(verifierTotp(s, code, t + 30_000)).toBe(true);
    expect(verifierTotp(s, code, t + 90_000)).toBe(false);
    expect(verifierTotp(s, "12345", t)).toBe(false);
    expect(verifierTotp(s, "abcdef", t)).toBe(false);
  });
  it("R9 — 10 codes de secours, seules les empreintes sont gardées", () => {
    const { codes, empreintes } = nouveauxCodesSecours();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(empreintes.join()).not.toContain(codes[0]);
    expect(empreinteCodeSecours(codes[3].toLowerCase())).toBe(empreintes[3]);
  });
});
