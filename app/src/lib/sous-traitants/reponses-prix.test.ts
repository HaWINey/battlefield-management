import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/organisation/db", () => ({}));
vi.mock("./organisation", () => ({}));
vi.mock("./demande-prix", () => ({}));
vi.mock("./agent-prix", () => ({}));
vi.mock("@/lib/reglages", () => ({}));
import { suiteDeLaDemande } from "./reponses-prix";

const id = { nom: "Exemple Construction" };

describe("suiteDeLaDemande", () => {
  it("réponse à notre courriel de campagne : oui", () => {
    expect(suiteDeLaDemande("RE: Du travail régulier en sous-traitance à Québec", id)).toBe(true);
  });
  it("nouveau courriel de sa part : non (ce n'est pas l'IA qui a écrit en premier)", () => {
    expect(suiteDeLaDemande("Liste de prix 2026", id)).toBe(false);
  });
  it("réponse à un autre fil (soumission partie de Gmail) : non", () => {
    expect(suiteDeLaDemande("RE: Demande de soumission – 2 comptoirs de quartz 24 x 108 po (Sainte-Foy)", id)).toBe(false);
  });
});
