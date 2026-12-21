import { describe, expect, it, vi } from "vitest";
import { courrielAvis } from "./avis-courriel";
import { IDENTITE_OPERATRICE as R } from "@/lib/organisation/identites.test.data";

vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn() }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));

describe("courriel d'avis sur la direction proposée", () => {
  const c = courrielAvis(R, { destNom: "Julie <x>", piece: "Cuisine", lien: "https://exemple.test/apercu/a/b", mot: "Voici <b>2</b> idées" });
  it("lien présent (bouton + lien à copier), signé Exemple, bon téléphone, aucun montant", () => {
    expect(c.sujet).toBe("Votre projet de cuisine : la direction proposée — Exemple Construction");
    expect(c.html.match(/https:\/\/exemple\.test\/apercu\/a\/b/g)?.length).toBe(2);
    expect(c.html).toContain("<br/>Exemple<br/>");
    expect(c.html).toContain("418 555-0142");
    expect(c.html).not.toMatch(/\d\s?\$|\$\s?\d/);
  });
  it("nom et mot échappés", () => {
    expect(c.html).toContain("Julie &lt;x&gt;");
    expect(c.html).toContain("Voici &lt;b&gt;2&lt;/b&gt; idées");
  });
});

describe("lien signé de la planche", () => {
  it("signature stable, refuse une autre planche, expiration à 60 jours", async () => {
    process.env.AUTH_SECRET = "secret-test";
    const { signerPlanche, verifierPlanche, lienExpire, urlApercu } = await import("./avis");
    expect(verifierPlanche("p1", signerPlanche("p1"))).toBe(true);
    expect(verifierPlanche("p2", signerPlanche("p1"))).toBe(false);
    expect(verifierPlanche("p1", "")).toBe(false);
    expect(urlApercu("p1")).toMatch(/\/apercu\/p1\/[0-9a-f]{24}$/);
    const maintenant = new Date("2026-11-21T12:00:00Z");
    expect(lienExpire(null, maintenant)).toBe(true);
    expect(lienExpire(new Date("2026-10-01T12:00:00Z"), maintenant)).toBe(false);
    expect(lienExpire(new Date("2026-09-01T12:00:00Z"), maintenant)).toBe(true);
  });
});
