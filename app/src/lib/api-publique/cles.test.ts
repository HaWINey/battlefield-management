import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cleDeLEntete, empreinteCle, expirationDe, formeCleValide, genererCle, nomCleValide, refusCle } from "./cles";

describe("clés de l'API publique", () => {
  it("génère « bm_ » + 43 caractères, préfixe d'affichage et empreinte SHA-256 de la clé entière", () => {
    const g = genererCle();
    expect(g.cle).toMatch(/^bm_[A-Za-z0-9_-]{43}$/);
    expect(formeCleValide(g.cle)).toBe(true);
    expect(g.prefixe).toBe(g.cle.slice(0, 11));
    expect(g.empreinte).toBe(createHash("sha256").update(g.cle).digest("hex"));
    expect(g.empreinte).toMatch(/^[0-9a-f]{64}$/);
    // L'empreinte ne contient pas la clé et deux clés diffèrent.
    expect(g.empreinte.includes(g.cle.slice(3))).toBe(false);
    expect(genererCle().cle).not.toBe(g.cle);
  });

  it("vérification : même clé → même empreinte ; une lettre de plus ou de moins → autre empreinte", () => {
    const { cle, empreinte } = genererCle();
    expect(empreinteCle(cle)).toBe(empreinte);
    expect(empreinteCle(`${cle}x`)).not.toBe(empreinte);
    expect(empreinteCle(cle.slice(0, -1))).not.toBe(empreinte);
  });

  it("forme : refuse tout ce qui n'est pas une clé (jeton OAuth, vide, trop court, caractères)", () => {
    for (const x of ["", "bm_", "bm_court", "bmx.abc.def", `bm_${"a".repeat(42)}`, `bm_${"a".repeat(44)}`, `bm_${"a".repeat(42)}!`, `BM_${"a".repeat(43)}`, null, 42])
      expect(formeCleValide(x)).toBe(false);
  });

  it("en-tête Authorization : Bearer seulement", () => {
    expect(cleDeLEntete("Bearer bm_x")).toBe("bm_x");
    expect(cleDeLEntete("bearer   bm_x  ")).toBe("bm_x");
    expect(cleDeLEntete("Basic Ym06eA==")).toBe("");
    expect(cleDeLEntete(null)).toBe("");
  });

  it("révoquée ou expirée = refusée ; expiration future ou absente = utilisable", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    expect(refusCle({ revoqueeAt: null, expireAt: null }, now)).toBeNull();
    expect(refusCle({ revoqueeAt: null, expireAt: new Date("2026-12-20T00:00:00Z") }, now)).toBeNull();
    expect(refusCle({ revoqueeAt: new Date("2026-12-01"), expireAt: null }, now)).toBe("revoquee");
    expect(refusCle({ revoqueeAt: null, expireAt: now }, now)).toBe("expiree");
    expect(refusCle({ revoqueeAt: null, expireAt: new Date("2026-12-18") }, now)).toBe("expiree");
  });

  it("nom et expiration saisis", () => {
    expect(nomCleValide("  Zapier <prod>  ")).toBe("Zapier prod");
    expect(nomCleValide("   ")).toBeNull();
    expect(nomCleValide("x".repeat(200))).toHaveLength(80);
    const now = new Date("2026-12-19T00:00:00Z");
    expect(expirationDe("", now)).toBeNull();
    expect(expirationDe(0, now)).toBeNull();
    expect(expirationDe(30, now)).toEqual(new Date("2027-01-18T00:00:00Z"));
    expect(expirationDe("90", now)).toEqual(new Date("2027-03-19T00:00:00Z"));
    for (const x of [-1, 1.5, 731, "abc"]) expect(expirationDe(x, now)).toBe("invalide");
  });
});
