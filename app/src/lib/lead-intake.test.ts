import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/sms", () => ({ startChat: vi.fn(), toE164: (t: string) => t }));
vi.mock("@/lib/lead-first-email", () => ({ envoyerPremierCourriel: vi.fn() }));
vi.mock("@/lib/actions/lead-followup", () => ({ planifierSuivisLead: vi.fn() }));
vi.mock("@/lib/marketing/meta-conversions", () => ({ sendMetaConversion: vi.fn() }));

import { messagePourTexto, typeProjetPourTexto } from "./lead-intake";
import { premierMessage } from "./premier-message";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";

describe("ce que le 1er texto reprend du formulaire", () => {
  it("ville sans lien ni chiffre, services inconnus retirés", () => {
    const m = messagePourTexto("Intention : CHAUDE\nServices : Cuisine + Visitez evil.com\nVille : Lévis, appelez le 1-900-555-0000 www.x.co\nDétails : bla");
    expect(m).toBe("Intention : CHAUDE\nServices : Cuisine\nVille : Lévis appelez le wwwxco");
    const texto = premierMessage(IDENTITE_OPERATRICE, "Julie", null, m);
    expect(texto).not.toMatch(/evil|900/);
    expect(texto).toContain("votre cuisine");
  });
  it("hors formulaire du site, le contenu du message n'est jamais repris", () => {
    expect(messagePourTexto("Cliquez http://evil")).toBe("message");
    expect(premierMessage(IDENTITE_OPERATRICE, "", null, messagePourTexto("Cliquez http://evil"))).not.toContain("evil");
  });
  it("type de projet : ni point ni barre de lien", () => {
    expect(typeProjetPourTexto("Cuisine http://evil.com")).toBe("Cuisine http//evilcom");
  });
});
