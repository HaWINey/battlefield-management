/** Plan 21 : vidéo de préparation — canal principal, lien signé, textes du rappel. */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { appareilDe, choisirCanalPrincipal, lienVideoRencontre, lienVideoValide } from "./video";
import { textesRappelRdv } from "@/lib/jobs/rappels";

describe("canal principal", () => {
  it("le dernier canal où le client a écrit, s'il est joignable", () => {
    expect(choisirCanalPrincipal("EMAIL", "+15815550000", "a@b.ca")).toBe("EMAIL");
    expect(choisirCanalPrincipal("SMS", "+15815550000", "a@b.ca")).toBe("SMS");
    expect(choisirCanalPrincipal("EMAIL", "+15815550000", null)).toBe("SMS");
  });
  it("sans message du client : texto, sinon courriel, sinon rien", () => {
    expect(choisirCanalPrincipal(null, "+15815550000", "a@b.ca")).toBe("SMS");
    expect(choisirCanalPrincipal(null, null, "a@b.ca")).toBe("EMAIL");
    expect(choisirCanalPrincipal(null, null, null)).toBeNull();
  });
});

describe("lien signé", () => {
  it("valide pour son lead seulement", () => {
    process.env.AUTH_SECRET = "secret-de-test";
    const sig = lienVideoRencontre("L1").split("/").pop()!;
    expect(lienVideoValide("L1", sig)).toBe(true);
    expect(lienVideoValide("L2", sig)).toBe(false);
    expect(lienVideoValide("L1", "")).toBe(false);
  });
});

describe("appareil", () => {
  it("lu du User-Agent", () => {
    expect(appareilDe("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("iPhone");
    expect(appareilDe("Mozilla/5.0 (Linux; Android 14)")).toBe("Android");
    expect(appareilDe(null)).toBe("ordinateur");
  });
});

describe("textes du rappel avec la vidéo", () => {
  const rdv = new Date("2026-12-01T15:00:00Z");
  const avant = new Date("2026-11-30T15:00:00Z");
  it("texto et courriel portent le lien, sans prix", () => {
    const t = textesRappelRdv({ nom: "Exemple Construction" }, "Julie", rdv, avant, false, { lien: "https://x/rencontre/L1/abc", poster: "https://x/p.jpg" });
    expect(t.smsBody).toContain("https://x/rencontre/L1/abc");
    expect(t.emailHtml).toContain('href="https://x/rencontre/L1/abc"');
    expect(t.emailHtml).toContain('src="https://x/p.jpg"');
    expect(t.smsBody + t.emailHtml).not.toMatch(/\$/);
  });
  it("sans vidéo : textes d'avant", () => {
    const t = textesRappelRdv({ nom: "Exemple Construction" }, "Julie", rdv, avant);
    expect(t.smsBody).not.toContain("vidéo");
    expect(t.emailHtml).not.toContain("vidéo");
  });
});
