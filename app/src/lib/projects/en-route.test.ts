import { describe, expect, it } from "vitest";
import { texteEnRoute } from "./en-route";
import { contientMontant } from "@/lib/courriel/transactionnels";

describe("texto « en route »", () => {
  it("en français, avec l'heure d'arrivée en heure de Québec, sans montant", () => {
    // 12 h 55 UTC le 1er décembre = 7 h 55 à Québec ; + 20 minutes = 8 h 15.
    const t = texteEnRoute({ prenom: "Robert", entreprise: "Exemple Construction", minutes: 20, maintenant: new Date("2026-12-01T12:55:00Z") });
    expect(t).toBe("Bonjour Robert ! Ici Exemple Construction : nous sommes en route vers chez vous. Arrivée prévue vers 8 h 15 (dans environ 20 minutes). À tout de suite !");
    expect(contientMontant(t)).toBe(false);
  });
  it("heure d'été : 13 h 40 UTC en juillet = 9 h 40 à Québec", () => {
    expect(texteEnRoute({ prenom: "Julie", entreprise: "Exemple Construction", minutes: 10, maintenant: new Date("2026-07-06T13:30:00Z") })).toContain("vers 9 h 40 (dans environ 10 minutes)");
  });
});
